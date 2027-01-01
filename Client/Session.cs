using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;

namespace RuneHall;

public partial class MainWindow
{
    private Task<Board?> Send(Command cmd) => host != null
        ? Task.FromResult<Board?>(host.Send(cmd))
        : guest!.Send(cmd);

    private void Apply(Board board)
    {
        lastSuccess = DateTime.UtcNow;
        if (failedPoll) { Notice.Text = ""; failedPoll = false; }
        if (state == null || board.Revision <= state.Revision) return;
        state = board;
        RenderRoom();
    }

    private async Task Poll()
    {
        if (polling || playingAction || state == null) return;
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

    private async void Act(string action, int value = 0, string? game = null)
    {
        if (playingAction || state is not { } before) return;
        int session = generation;
        playingAction = true;
        Notice.Text = "";
        try
        {
            Board? next;
            try { next = await Send(new Command(action, before.Revision, value, game)); }
            catch (RuleError e) when (e.Status == 409 && action == "ready" && session == generation)
            {
                next = await Send(new Command("poll", 0));
                if (session != generation) return;
                if (next!.Phase == "lobby" && next.Game == before.Game &&
                    next.Members.Single(p => p.Id == me).Ready == before.Members.Single(p => p.Id == me).Ready)
                    next = await Send(new Command("ready", next.Revision));
            }
            if (session == generation) Apply(next!);
        }
        catch (Exception e)
        {
            if (session == generation)
                Notice.Text = e is RuleError ? e.Message : "Нет подтверждения от ведущего. Проверьте состояние игры.";
        }
        finally { playingAction = false; }
    }

    private async Task Disconnect()
    {
        timer.Stop();
        generation++;
        var local = host;
        var remote = guest;
        host = null;
        guest = null;
        state = null;
        editing = failedPoll = false;
        try
        {
            if (local != null) await local.DisposeAsync();
            if (remote != null) await remote.Send(new Command("leave", 0)).WaitAsync(TimeSpan.FromSeconds(1));
        }
        catch (Exception) { /* Сессию отключившегося гостя удалит ведущий. */ }
        finally { remote?.Dispose(); }
    }

    private async Task Leave(string? reason = null)
    {
        if (state == null) return;
        if (reason == null && host != null && state.Members.Length > 1 && !ConfirmClose()) return;
        Body.IsEnabled = false;
        await Disconnect();
        Home();
        Body.IsEnabled = true;
        Notice.Text = reason ?? "";
    }

    private bool ConfirmClose() => MessageBox.Show(this, "Закрыть комнату для всех игроков?", "RuneHall",
        MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No) == MessageBoxResult.Yes;

    private async void ClosingApp(object? sender, CancelEventArgs args)
    {
        if (closing) return;
        if (host != null && state?.Members.Length > 1 && !ConfirmClose()) { args.Cancel = true; return; }
        closing = true;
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

    private void ToggleScreen()
    {
        bool full = WindowStyle != WindowStyle.None;
        WindowState = WindowState.Normal;
        WindowStyle = full ? WindowStyle.None : WindowStyle.SingleBorderWindow;
        ResizeMode = full ? ResizeMode.NoResize : ResizeMode.CanResize;
        if (full) WindowState = WindowState.Maximized;
        else
        {
            var area = SystemParameters.WorkArea;
            Width = Math.Min(1280, area.Width * 0.9);
            Height = Math.Min(800, area.Height * 0.9);
            Left = (area.Width - Width) / 2;
            Top = (area.Height - Height) / 2;
        }
    }

    private void KeyPressed(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.F11) { ToggleScreen(); e.Handled = true; }
        if (e.Key == Key.Escape && !entering)
        {
            if (editing) { editing = false; RenderRoom(); }
            else if (state == null && Brand.Visibility != Visibility.Visible) Home();
            else if (WindowStyle == WindowStyle.None) ToggleScreen();
            e.Handled = true;
        }
    }

    private bool update;
    private void OnLaunch(object sender, RoutedEventArgs args) => CheckRelease(sender, args);

    private async void CheckRelease(object sender, RoutedEventArgs args)
    {
        const string releases = "https://github.com/Malfrom/RuneHall/releases/latest";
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
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(6) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"RuneHall/{version}");
            using var response = await http.GetAsync("https://api.github.com/repos/Malfrom/RuneHall/releases/latest");
            if (response.StatusCode == HttpStatusCode.NotFound)
            {
                VersionLink.Content = $"v{version}   ·   Нет доступных релизов. Повторить";
                return;
            }
            response.EnsureSuccessStatusCode();
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var remote = Versions.Stable(json.RootElement.GetProperty("tag_name").GetString()) ?? throw new InvalidDataException();
            update = remote > Version.Parse(version);
            VersionLink.Content = update ? $"v{version}   ·   Скачать v{remote} на GitHub" : $"v{version}   ·   Версия актуальна";
            if (update) VersionLink.Foreground = Frost;
        }
        catch { VersionLink.Content = $"v{version}   ·   GitHub недоступен. Повторить"; }
        finally { VersionLink.IsEnabled = true; }
    }
}
