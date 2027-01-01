using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Threading;

namespace Asterwyld;

public partial class MainWindow : Window
{
    private readonly TextBox name = new() { MaxLength = 18, Text = $"Странник{Random.Shared.Next(100, 1000)}" };
    private readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMilliseconds(450) };
    private static string ProfilePath(string app) =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), app, "name.txt");
    private readonly string profile = ProfilePath("Asterwyld");
    private AdventureMap? customMap;
    private const string MapGame = "adventure";
    private DirectHost? host;
    private GuestConnection? guest;
    private Board? state;
    private Guid me;
    private IPAddress address = IPAddress.Loopback;
    private bool editing, entering, playingAction, polling, closing, failedPoll;
    private int generation;
    private DateTime? lastSuccess;
    private Brush Gold => (Brush)FindResource("Gold");
    private Brush Frost => (Brush)FindResource("Frost");
    private Brush Dim => (Brush)FindResource("Dim");
    private static Brush Ink(string hex) => (SolidColorBrush)new BrushConverter().ConvertFromString(hex)!;

    public MainWindow()
    {
        InitializeComponent();
        previewExpanded = LoadPreviewPreference();
        PreviewScroll.Resources[typeof(ScrollBar)] = FindResource("MapScrollBar");
        ConfigureAudio();
        PreviewMouseDown += (_, _) =>
        {
            if (SoundPanel.IsVisible && !SoundPanel.IsMouseOver && !AudioToggle.IsMouseOver)
                SoundPanel.Visibility = Visibility.Collapsed;
        };
        foreach (var path in new[] { profile, ProfilePath("RuneHall") })
        {
            try
            {
                if (!File.Exists(path)) continue;
                var savedName = File.ReadAllText(path).Trim();
                if (savedName.Length == 0) continue;
                name.Text = savedName;
                break;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        timer.Tick += async (_, _) => await Poll();
        Home();
    }

    private static TextBlock Text(string text, double size, Brush? brush = null, bool heading = false) => new()
    {
        Text = text, FontSize = size, Foreground = brush ?? Brushes.WhiteSmoke,
        FontFamily = new FontFamily(heading ? "Georgia" : "Segoe UI"), TextWrapping = TextWrapping.Wrap,
        VerticalAlignment = VerticalAlignment.Center
    };

    private static Button ButtonFor(object label, Action click, bool primary = false)
    {
        var b = new Button { Content = label, MinHeight = 46, Margin = new Thickness(0, 7, 0, 0) };
        if (primary)
        {
            b.Background = new LinearGradientBrush(Color.FromRgb(255,229,170), Color.FromRgb(216,166,91), 90);
            b.Foreground = Ink("#261B10");
            b.BorderBrush = Ink("#FFEBC4");
            b.MinHeight = 52;
            b.FontSize = 19;
        }
        b.Click += (_, _) => click();
        return b;
    }

    private void Add(FrameworkElement element, int gap = 0)
    {
        if (gap != 0) element.Margin = new Thickness(0, gap, 0, 0);
        Body.Children.Add(element);
    }

    private void Begin(string? title = null)
    {
        HidePreview();
        updateRows.Clear();
        Body.Children.Clear();
        Notice.Text = "";
        Brand.Visibility = title == null ? Visibility.Visible : Visibility.Collapsed;
        if (title != null) Add(Text(title, 36, Gold, true));
    }

    private void Home() => ShowHome(null);

    private void ShowHome(MapEntry? installed)
    {
        Begin();
        Add(Text("Имя игрока", 16, Dim));
        Add(name, 6);
        ShowMaps(inLobby: false, installed);
        void AddButtonRow(Button left, Button right, int gap)
        {
            left.Margin = new Thickness(0,0,5,0);
            right.Margin = new Thickness(5,0,0,0);
            Add(new UniformGrid { Columns = 2, Children = { left, right } }, gap);
        }

        var find = ButtonFor("Найти карту", GitMaps);
        find.ToolTip = "Поиск и загрузка карт с GitHub";
        var import = ButtonFor("+  Добавить", LoadAdventure);
        import.ToolTip = "Добавить карту из файла";
        AddButtonRow(find, import, 12);

        var create = ButtonFor(selectedBattle == null ? "Создать комнату" : "Играть", () =>
        {
            if (selectedBattle != null) BastionPage();
            else if (configuration != null) ChooseNetwork();
            else _ = Enter(null);
        }, true);
        create.IsEnabled = customMap != null || selectedBattle != null;
        AddButtonRow(create, ButtonFor("Войти по приглашению", JoinPage), 14);
    }

    private void JoinPage()
    {
        Begin("Войти по приглашению");
        Add(Text("Имя игрока", 16, Dim), 22);
        Add(name, 6);
        Add(Text(configuration == null ? "Вставьте приглашение от ведущего" :
            "Введите код комнаты или вставьте приглашение", 16, Dim), 18);
        var field = new TextBox { MaxLength = 180, TextWrapping = TextWrapping.Wrap, Height = 110, FontSize = 16 };
        Add(field, 6);
        Add(ButtonFor("Вставить из буфера", () =>
        {
            try { field.Text = Clipboard.GetText().Trim(); }
            catch { Notice.Text = "Не удалось прочитать буфер. Нажмите Ctrl+V в поле."; }
        }));
        var connect = ButtonFor("Подключиться", () => _ = Enter(field.Text), true);
        connect.IsDefault = true;
        Add(connect, 24);
        Add(ButtonFor("Назад", Home));
        field.Focus();
    }

    private async Task Enter(string? invitation, bool internet = false, string? selectedGame = null)
    {
        if (entering || state != null || closing) return;
        entering = true;
        Body.IsEnabled = false;
        Notice.Text = invitation == null ? "Открываем комнату…" : "Подключаемся…";
        try
        {
            Welcome welcome;
            var gameId = selectedGame ?? MapGame;
            var map = invitation == null && gameId == MapGame ? customMap ?? throw new RuleError("Выберите карту для игры.") : null;
            transfer = new MapTransfer(GuestMusic);
            if (internet || (invitation != null && !invitation.Trim().StartsWith("RH1/", StringComparison.Ordinal)))
            {
                internet = true;
                if (invitation != null && !System.Text.RegularExpressions.Regex.IsMatch(invitation.Trim(), "^[A-Za-z2-9]{8}$"))
                    throw new RuleError("Нужен код из 8 символов или полное приглашение RH1/.");
                if (configuration == null) throw new RuleError("В этой сборке EOS не настроен. Для прямого входа вставьте приглашение RH1/ целиком.");
#if WITH_EOS
                runtime ??= new EosRuntime(configuration);
                pulse.Start();
                Notice.Text = "Входим в игровую сеть…";
                await runtime.Login(name.Text).WaitAsync(TimeSpan.FromSeconds(35));
                Notice.Text = "Открываем комнату EOS…";
                online = new OnlineRoom(runtime,Bastion.NetworkVersion);
                welcome = await online.Open(name.Text.Trim(), gameId, map, invitation);
                online.BattleReceived += ReceiveBattle;
#else
                throw new RuleError("Сборка поддерживает только прямые подключения.");
#endif
            }
            else if (invitation == null)
            {
                address = LocalAddresses().FirstOrDefault() ?? IPAddress.Loopback;
                host = new DirectHost(name.Text, MapGame, map: map);
                await host.StartAsync();
                welcome = host.Owner;
            }
            else
            {
                guest = new GuestConnection(Invite.Parse(invitation));
                welcome = await guest.Join(name.Text.Trim());
            }
            if (welcome.Board.Game == "bastion")
                await PrepareNetworkBattle();
            else if (!Hosting)
                welcome = welcome with { Board = await transfer.Resolve(welcome.Board, AskForMap, RawSend) };
            if (closing) { await Disconnect(); return; }
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(profile)!);
                File.WriteAllText(profile, name.Text.Trim());
            }
            catch (Exception) { }
            me = welcome.Id;
            lastSuccess = DateTime.UtcNow;
            state = welcome.Board;
            if (!Hosting) audio?.Lobby(LobbySound.Arrival);
            RenderRoom();
            timer.Start();
        }
        catch (Exception e)
        {
            await Disconnect();
            Notice.Text = e is RuleError or FormatException ? e.Message :
                internet ? "Сетевое соединение не установлено. Проверьте код и доступность EOS." :
                invitation == null ? "Не удалось открыть TCP 5187. Проверьте, не создана ли уже комната на этом ПК." :
                "Нет связи с ведущим. Проверьте приглашение, сеть и доступность TCP 5187.";
        }
        finally { entering = false; Body.IsEnabled = true; }
    }

    private static IPAddress[] LocalAddresses()
    {
        try
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
                .OrderByDescending(n => n.GetIPProperties().GatewayAddresses.Count > 0)
                .ThenByDescending(n => n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211)
                .SelectMany(n => n.GetIPProperties().UnicastAddresses.Select(a => a.Address))
                .Where(a => !a.IsIPv6LinkLocal && !a.IsIPv6Multicast && !a.ToString().StartsWith("169.254."))
                .Distinct().OrderBy(a => a.AddressFamily != AddressFamily.InterNetwork).ToArray();
        }
        catch (NetworkInformationException) { return []; }
    }

    private void AddressPage()
    {
        editing = true;
        Begin("Адрес для друзей");
        Add(Text("В одной сети выберите адрес вашего ПК. Для подключения через интернет введите доступный извне IP вручную.", 17, Dim), 18);
        var field = new TextBox { Text = address.ToString(), MaxLength = 48 };
        Add(field, 15);
        var addresses = LocalAddresses();
        var list = new ComboBox { ItemsSource = addresses, FontSize = 16, Height = 36 };
        list.SelectionChanged += (_, _) => { if (list.SelectedItem is IPAddress ip) field.Text = ip.ToString(); };
        if (addresses.Length > 0) Add(list, 8);
        Add(Text("Для IPv4 за роутером нужен проброс TCP 5187 на этот ПК. При CGNAT попросите ведущего с публичным адресом создать комнату.", 16, Dim), 18);
        Add(ButtonFor("Сохранить адрес", () =>
        {
            if (!IPAddress.TryParse(field.Text.Trim(), out var ip) || ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.IPv6Any))
            { Notice.Text = "Введите IP-адрес без порта."; return; }
            address = ip;
            editing = false;
            RenderRoom();
        }, true), 22);
        Add(ButtonFor("Назад", () => { editing = false; RenderRoom(); }));
    }

    private void CopyInvite()
    {
        try
        {
            Clipboard.SetText(online != null ? state!.Code : new Invite(address, state!.Code, host!.Pin).ToString());
            Notice.Text = "Скопировано. Отправьте приглашение друзьям лично.";
        }
        catch { Notice.Text = "Буфер обмена занят. Повторите попытку."; }
    }

    private void RenderRoom()
    {
        if (state is not { } s || editing) return;
        audio?.Scene(s);
        var game = Catalog.Find(s.Game)!;
        bool siege = s.Game == "bastion";
        if (siege && s.Phase == "play" && online != null)
        {
            var lineup = s.Lineup;
            if (lineup != null && battle != null && battle.MatchRevision != lineup.Revision)
                CloseBattle();
            OpenBattle(lineup?.Members ?? s.Members, me, false, lineup?.Revision ?? 0);
            if (online.Hosting && lineup != null && lineup.Members[0].Id == me)
                battle?.SyncDepartures(lineup, s.Members);
            return;
        }
        CloseBattle();
        if (s.Phase == "lobby")
        {
            Begin(online == null ? "Локальная комната" : "Код  " + s.Code);
            if (Hosting)
            {
                var row = new DockPanel();
                var edit = ButtonFor("Адрес", AddressPage);
                edit.Margin = new Thickness(10, 7, 0, 0);
                DockPanel.SetDock(edit, Dock.Right);
                if (online == null) row.Children.Add(edit);
                row.Children.Add(ButtonFor(online == null ? "Скопировать приглашение" : "Скопировать код", CopyInvite));
                Add(row, 4);
                if (online == null) Add(Text(IPAddress.IsLoopback(address) ? "Только этот ПК. Для друзей выберите «Адрес»." :
                    $"В приглашении виден IP  {address}", 15, Dim), 5);
                if (siege) Add(Text($"{game.Title}  ·  v{Bastion.NetworkVersion}", 22, Frost,true), 12);
                else Add(ButtonFor(Text(MapLabel(s.Map!) + "    ⇄    Сменить", 17), ChangeRoomMap), 9);
            }
            else if (s.Map is { } level)
                Add(ButtonFor(Text(MapLabel(level) + "   ·   Сохранить в мои карты", 17), () => KeepMap(level)), 9);
            else Add(Text($"{game.Title}  ·  v{Bastion.NetworkVersion}", 22, Frost, true), 12);
            Add(Text(siege ? "Выберите героя после старта. Ведущий определяет правила набора." : game.Rules, 16, Dim), 8);
            Add(Text($"Игроки  {s.Members.Length} / {Catalog.Limit}", 16, Gold), 13);
            foreach (var p in s.Members)
            {
                var row = new DockPanel();
                var tag = Text(p == s.Members[0] ? "Ведущий" : p.Ready ? "Готов" : "Ожидание", 16, p.Ready ? Frost : Dim);
                DockPanel.SetDock(tag, Dock.Right);
                row.Children.Add(tag);
                row.Children.Add(Text(p.Name + (p.Id == me ? "  (вы)" : ""), 17));
                Add(row, 3);
            }
            if (Hosting)
            {
                bool enough = s.Members.Length >= game.Minimum;
                bool ready = s.Members.Skip(1).All(p => p.Ready);
                var launch = ButtonFor(!enough ? "Пригласите ещё одного игрока" : !ready ? "Ждём готовности игроков" :
                    "Начать игру", () => Act("start"), true);
                launch.IsEnabled = enough && ready;
                Add(launch, 16);
            }
            else Add(ButtonFor(s.Members.Single(p => p.Id == me).Ready ? "Отменить готовность" : "Готов", () => Act("ready"), true), 16);
            if (s.Message.Length > 0) Notice.Text = s.Message;
        }
        else
        {
            Begin(game.Title);
            Add(Text(game.Rules, 17, Dim), 14);
            var active = s.Members[s.Turn];
            bool mine = s.Phase == "play" && active.Id == me;
            Add(Text(s.Phase == "end" ? s.Message : mine ? "Ваш ход" : "Ходит " + active.Name, 23, Frost), 18);
            DrawAdventure(s, mine);
            if (s.Phase == "play") Notice.Text = s.Message;
            if (Hosting) Add(ButtonFor("Вернуться в лобби", () => Act("back")), 20);
        }
        Add(ButtonFor(Hosting ? "Закрыть комнату" : "Выйти из комнаты", () => _ = Leave()), 10);
    }
}
