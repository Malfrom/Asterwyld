using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Shell;

namespace Asterwyld;

public partial class MainWindow
{
    private readonly EosConfig? configuration = EosConfig.Read();
    private readonly System.Windows.Threading.DispatcherTimer pulse = new() { Interval = TimeSpan.FromMilliseconds(20) };
#if WITH_EOS
    private EosRuntime? runtime;
#endif
    private IOnlineRoom? online;
    private bool Hosting => host != null || online?.Hosting == true;
    private MapTransfer transfer = new();
    private bool confirming;
    private void ChooseNetwork()
    {
        Begin("Создать комнату");
        Add(Text("Для игры через интернет достаточно отправить друзьям код. Гостевой профиль создаётся через Epic Online Services.", 17, Dim), 24);
        Add(ButtonFor("Через интернет", () => _ = Enter(null, true), true), 12);
        Add(Text("Для игры в одной сети можно подключиться напрямую по приглашению с IP-адресом.", 17, Dim), 24);
        Add(ButtonFor("Прямое подключение", () => _ = Enter(null)), 12);
        Add(ButtonFor("Назад", Home), 28);
    }

    private bool AskForMap(MapOffer offer)
    {
        confirming = true;
        try
        {
            return MessageBox.Show(this,
                $"Ведущий предлагает карту «{offer.Title}» ({offer.Bytes} байт).\n" +
                $"{RevisionLabel(offer.Version, offer.Digest)}\n\n" +
                (offer.MusicBytes == 0 ? "" : $"Музыка карты ({offer.MusicBytes / 1048576.0:F2} МиБ) будет взята из библиотеки или загружена с GitHub.\n\n") +
                "Загружайте карты только от тех, кому доверяете. Карта содержит поле и правила. " +
                "Она останется в памяти до выхода. Сохранить файл можно отдельно.\n\n" +
                "Загрузить карту? При отказе вы выйдете из комнаты.", "Пользовательская карта",
                MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No) == MessageBoxResult.Yes;
        }
        finally { confirming = false; }
    }

    private async Task<byte[]> GuestMusic(AdventureMap map)
    {
        var session = generation;
        try
        {
            var local = library.LoadTrack(map);
            if (local != null) return local;
            Notice.Text = "Загружаем музыку карты с GitHub…";
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var data = await MapReleases.GuestTrack(map,timeout.Token);
            if (generation != session) throw new OperationCanceledException();
            Notice.Text = "";
            return data;
        }
        catch (Exception ex) when (ex is HttpRequestException or IOException or InvalidDataException or
            UnauthorizedAccessException or JsonException or OperationCanceledException or RuleError)
        {
            throw new RuleError("Не удалось получить музыку этой версии. Проверьте доступ к GitHub или импортируйте карту с music.wav вручную.",403);
        }
    }

    private async Task<Board?> Send(Command cmd)
    {
        var current = transfer;
        var local = Hosting;
        var session = generation;
        var board = await RawSend(cmd);
        if (board == null || local || session != generation) return board;
        if (board.Game == "bastion")
        {
            if (online == null || state?.Game != "bastion") throw new InvalidDataException();
            return board;
        }
        return await current.Resolve(board, AskForMap, RawSend);
    }

    private Task<Board?> RawSend(Command cmd) => online != null ? online.Send(cmd) : host != null
        ? Task.FromResult<Board?>(host.Send(cmd))
        : guest!.Send(cmd);

    private void Apply(Board board)
    {
        lastSuccess = DateTime.UtcNow;
        if (failedPoll) { Notice.Text = ""; failedPoll = false; }
        if (state == null || board.Revision <= state.Revision) return;
        audio?.Lobby(LobbyChanges.Compare(state, board, me));
        state = board;
        RenderRoom();
    }

    private async Task Poll()
    {
        if (polling || playingAction || confirming || state == null) return;
        int session = generation;
        polling = true;
        try
        {
            var next = await Send(new Command("poll", state.Revision));
            if (session == generation) Apply(next!);
        }
        catch (Exception e)
        {
            if (session != generation) return;
            if (e is RuleError { Status: 403 }) { await Leave(e.Message); return; }
            if (e is RuleError { Status: 401 } or InvalidDataException || DateTime.UtcNow - lastSuccess > TimeSpan.FromSeconds(45))
            {
                await Leave("Связь с комнатой потеряна. Попросите новое приглашение.");
                return;
            }
            failedPoll = true;
            Notice.Text = "Нет связи с ведущим. Пробуем подключиться снова…";
        }
        finally { polling = false; }
    }

    private async void Act(string action, int value = 0, MapEntry? replacement = null, Guid target = default)
    {
        if (playingAction || state is not { } before) return;
        int session = generation;
        playingAction = true;
        Notice.Text = "";
        try
        {
            Board? next;
            try { next = await Send(new Command(action, before.Revision, value, replacement == null ? null : MapGame, replacement?.Map) { Target = target }); }
            catch (RuleError e) when (e.Status == 409 && action == "dismiss" && session == generation)
            {
                next = await Send(new Command("poll",0));
                if (session != generation) return;
                if (next?.Lineup != null && next.Lineup.Revision == before.Lineup?.Revision &&
                    next.Members.Skip(1).Any(m => m.Id == target))
                    next = await Send(new Command(action,next.Revision) { Target = target });
            }
            catch (RuleError e) when (e.Status == 409 && action == "ready" && session == generation)
            {
                next = await Send(new Command("poll", 0));
                if (session != generation) return;
                if (next!.Phase == "lobby" && next.Game == before.Game && ReferenceEquals(next.Map, before.Map) &&
                    next.Members.Single(p => p.Id == me).Ready == before.Members.Single(p => p.Id == me).Ready)
                    next = await Send(new Command("ready", next.Revision));
            }
            if (session != generation) return;
            if (replacement != null)
            {
                chosenRevisions[replacement.Map.Title] = replacement.Id;
                selectedMapId = replacement.Id;
                customMap = replacement.Map;
            }
            Apply(next!);
        }
        catch (Exception e)
        {
            if (session == generation && e is RuleError { Status: 403 }) { await Leave(e.Message); return; }
            if (session == generation)
                Notice.Text = e is RuleError ? e.Message : "Нет подтверждения от ведущего. Проверьте состояние игры.";
        }
        finally { playingAction = false; }
    }

    private async Task Disconnect()
    {
        CloseBattle();
        if (online != null) online.BattleReceived -= ReceiveBattle;
        timer.Stop();
        generation++;
        var network = online;
        var local = host;
        var remote = guest;
        host = null;
        guest = null;
        state = null;
        audio?.Scene(null);
        transfer = new();
        editing = failedPoll = false;
        try
        {
            if (local != null) await local.DisposeAsync();
            if (remote != null) await remote.Send(new Command("leave", 0)).WaitAsync(TimeSpan.FromSeconds(1));
        }
        catch (Exception) { /* Сессию отключившегося гостя удалит ведущий. */ }
        finally { remote?.Dispose(); }
        if (network != null)
        {
            if (!network.Hosting)
            {
                try { await network.Send(new Command("leave", 0)).WaitAsync(TimeSpan.FromSeconds(1)); }
                catch (Exception) { }
            }
            online = null;
            try { await network.DisposeAsync(); }
            catch (Exception) { /* Network teardown is best-effort. */ }
        }
    }

    private async Task Leave(string? reason = null)
    {
        if (state == null) return;
        if (reason == null && Hosting && state.Members.Length > 1 && !ConfirmClose()) return;
        if (!Hosting && state.Phase == "lobby") audio?.Lobby(LobbySound.Departure);
        Body.IsEnabled = false;
        await Disconnect();
        Home();
        Body.IsEnabled = true;
        Notice.Text = reason ?? "";
    }

    private bool ConfirmClose() => MessageBox.Show(this, "Закрыть комнату для всех игроков?", "Asterwyld",
        MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No) == MessageBoxResult.Yes;

    private async void ClosingApp(object? sender, CancelEventArgs args)
    {
        if (closing) return;
        if (Hosting && state?.Members.Length > 1 && !ConfirmClose()) { args.Cancel = true; return; }
        closing = true;
        CloseBattle();
        if (state == null) return;
        args.Cancel = true;
        IsEnabled = false;
        await Task.Yield();
        await Disconnect();
        Close();
    }

    private void Quit(object sender, RoutedEventArgs args) => Close();
    private void Minimize(object sender, RoutedEventArgs args) => WindowState = WindowState.Minimized;
    private void ChangeScreen(object sender, RoutedEventArgs args) => ToggleScreen();

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref uint value, int size);

    private bool windowPositioned;

    private void ToggleScreen()
    {
        // Both modes use WindowStyle.None. Only windowed mode needs native drag and resize zones.
        if (WindowState != WindowState.Maximized)
        {
            ResizeMode = ResizeMode.NoResize;
            WindowChrome.SetWindowChrome(this,null);
            WindowState = WindowState.Maximized;
        }
        else
        {
            // Read the maximized window's monitor before Windows restores its normal bounds.
            Rect area = SystemParameters.WorkArea;
            if (!windowPositioned && PresentationSource.FromVisual(this)?.CompositionTarget is { } display)
            {
                var origin = display.TransformFromDevice.Transform(PointToScreen(new Point(0,0)));
                area = new Rect(origin,RenderSize);
            }
            WindowChrome.SetWindowChrome(this,new WindowChrome {
                CaptionHeight = 55, ResizeBorderThickness = new Thickness(7),
                GlassFrameThickness = new Thickness(0), CornerRadius = new CornerRadius(0),
                UseAeroCaptionButtons = false
            });
            ResizeMode = ResizeMode.CanResize;
            WindowState = WindowState.Normal;
            if (!windowPositioned)
            {
                windowPositioned = true;
                Width = Math.Clamp(area.Width * 0.9,MinWidth,1280);
                Height = Math.Clamp(area.Height * 0.9,MinHeight,800);
                Left = area.Left + (area.Width - Width) / 2;
                Top = area.Top + (area.Height - Height) / 2;
            }
            if (OperatingSystem.IsWindowsVersionAtLeast(10,0,22000))
            {
                const int BorderColor = 34;
                uint noColor = 0xFFFFFFFE;
                DwmSetWindowAttribute(new WindowInteropHelper(this).Handle,BorderColor,ref noColor,sizeof(uint));
            }
        }
    }

    protected override void OnStateChanged(EventArgs e)
    {
        base.OnStateChanged(e);
        if (WindowState == WindowState.Minimized || ViewButton == null) return;
        bool full = WindowState == WindowState.Maximized;
        ViewButton.Content = full ? "\uE923" : "\uE922";
        ViewButton.ToolTip = full ? "В окно (F11)" : "Во весь экран (F11)";
    }

    private void KeyPressed(object sender, KeyEventArgs e)
    {
        if (battle != null)
        {
            if (e.Key is Key.Escape or Key.F11)
            {
                e.Handled = true;
                if (!e.IsRepeat)
                {
                    if (e.Key == Key.F11) ToggleScreen();
                    else battle.MenuKey();
                }
            }
            return;
        }
        if (e.Key == Key.Escape && ArenaZoom.Visibility == Visibility.Visible)
        {
            CloseArena(sender,e);
            PlayClick();
            e.Handled = true;
            return;
        }
        if (e.Key == Key.Escape && Keyboard.FocusedElement is System.Windows.Controls.ComboBox { IsDropDownOpen: true })
            return;
        if (e.Key == Key.Escape && SoundPanel.IsVisible)
        {
            SoundPanel.Visibility = Visibility.Collapsed;
            AudioToggle.Focus();
            PlayClick();
            e.Handled = true;
            return;
        }
        if (e.Key == Key.F11) { ToggleScreen(); PlayClick(); e.Handled = true; }
        if (e.Key == Key.Escape && !entering)
        {
            if (editing) { editing = false; RenderRoom(); }
            else if (state == null && Brand.Visibility != Visibility.Visible) Home();
            else if (WindowState == WindowState.Maximized) ToggleScreen();
            else return;
            PlayClick();
            e.Handled = true;
        }
    }

    private bool update;
    private void OnLaunch(object sender, RoutedEventArgs args)
    {
        StartAudio();
        Closed += (_,_) => mapLifetime.Cancel();
        _ = CheckInstalledMaps();
        if (Environment.GetCommandLineArgs().Skip(1).Contains("--maps")) GitMaps();
#if WITH_EOS
        pulse.Tick += (_, _) =>
        {
            try { runtime?.Tick(); online?.Pump(); }
            catch (RuleError e) { Notice.Text = e.Message; }
        };
        Closed += (_, _) => { pulse.Stop(); runtime?.Dispose(); };
#endif
        CheckRelease(sender, args);
    }

    private async void CheckRelease(object sender, RoutedEventArgs args)
    {
        const string releases = ReleaseChannel.Latest;
        if (update)
        {
            try { Process.Start(new ProcessStartInfo(releases) { UseShellExecute = true }); }
            catch { VersionLink.Content = releases; }
            return;
        }
        string version = Assembly.GetExecutingAssembly().GetName().Version!.ToString(3);
        VersionLink.IsEnabled = false;
        VersionLink.Content = $"v{version}   ·   Проверяем версию…";
        try
        {
            using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"Asterwyld/{version}");
            var remote = await ReleaseChannel.LatestVersion(http,timeout.Token);
            update = remote > Version.Parse(version);
            VersionLink.Content = update ? $"v{version}   ·   Скачать v{remote} на GitHub" : $"v{version}   ·   Версия актуальна";
            if (update) VersionLink.Foreground = Frost;
        }
        catch { VersionLink.Content = $"v{version}   ·   GitHub недоступен. Повторить"; }
        finally { VersionLink.IsEnabled = true; }
    }
}
