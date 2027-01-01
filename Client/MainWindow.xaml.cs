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
    private Game chosen = Catalog.Games[0];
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
    private static readonly string[] Runes = ["◇","☀","☾","♞","⚓","♜","✦"];

    public MainWindow()
    {
        InitializeComponent();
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
        Body.Children.Clear();
        Notice.Text = "";
        Brand.Visibility = title == null ? Visibility.Visible : Visibility.Collapsed;
        if (title != null) Add(Text(title, 36, Gold, true));
    }

    private void Home()
    {
        Begin();
        Add(Text("Имя игрока", 16, Dim));
        Add(name, 6);
        Add(Text("Выберите игру", 16, Dim), 18);
        foreach (var game in Catalog.Games.Where(g => g.Id is "pairs" or "stones"))
        {
            bool active = chosen == game;
            var row = new DockPanel();
            var icon = Text(game.Id == "pairs" ? "✧" : "♜", 34, active ? Frost : Dim);
            icon.FontFamily = new FontFamily("Segoe UI Symbol");
            icon.Width = 55;
            row.Children.Add(icon);
            var mark = Text(active ? "◉" : "○", 23, active ? Frost : Dim);
            DockPanel.SetDock(mark, Dock.Right);
            row.Children.Add(mark);
            var details = new StackPanel();
            details.Children.Add(Text(game.Title, 20, null, true));
            details.Children.Add(Text($"{game.Minimum}–8 игроков  ·  " + (game.Id == "pairs" ? "Вместе" : "Каждый за себя"), 14, Dim));
            row.Children.Add(details);
            var option = ButtonFor(row, () => { chosen = game; Home(); });
            option.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            if (active) { option.BorderBrush = Frost; option.Background = Ink("#D3133949"); }
            Add(option);
        }
        var files = new DockPanel();
        var import = ButtonFor("+  Добавить", LoadAdventure);
        import.ToolTip = "Добавить карту из файла";
        import.Margin = new Thickness(9,7,0,0);
        DockPanel.SetDock(import, Dock.Right);
        files.Children.Add(import);
        var find = ButtonFor("Найти карту", GitMaps);
        find.ToolTip = "Поиск и загрузка карт с GitHub";
        find.Margin = new Thickness(9,7,0,0);
        DockPanel.SetDock(find, Dock.Right);
        files.Children.Add(find);
        var file = ButtonFor("Мои карты", ShowLibrary);
        if (chosen.Id == "adventure") { file.BorderBrush = Frost; file.Background = Ink("#D3133949"); }
        files.Children.Add(file);
        Add(files);
        if (chosen.Id == "adventure" && customMap != null)
            Add(new TextBlock { Text = MapLabel(customMap), TextTrimming = TextTrimming.CharacterEllipsis,
                FontSize = 17, Foreground = Frost, ToolTip = MapLabel(customMap) + "  ·  " + selectedMapId?[..8] }, 7);
        Add(Text(chosen.Rules, 16, Dim), 8);
        Add(ButtonFor("Создать комнату", () => { if (configuration != null) ChooseNetwork(); else _ = Enter(null); }, true), 11);
        Add(ButtonFor("Войти по приглашению", JoinPage), 10);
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
        if (internet || invitation != null) Bastion.Select(Bastion.NetworkVersion);
        entering = true;
        Body.IsEnabled = false;
        Notice.Text = invitation == null ? "Открываем комнату…" : "Подключаемся…";
        try
        {
            Welcome welcome;
            var gameId = selectedGame ?? chosen.Id;
            var map = gameId == "adventure" ? customMap : null;
            transfer = new MapTransfer();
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
                online = new OnlineRoom(runtime, Bastion.Version);
                welcome = await online.Open(name.Text.Trim(), gameId, map, invitation);
                online.BattleReceived += ReceiveBattle;
#else
                throw new RuleError("Сборка поддерживает только прямые подключения.");
#endif
            }
            else if (invitation == null)
            {
                address = LocalAddresses().FirstOrDefault() ?? IPAddress.Loopback;
                host = new DirectHost(name.Text, chosen.Id, map: map);
                await host.StartAsync();
                welcome = host.Owner;
            }
            else
            {
                guest = new GuestConnection(Invite.Parse(invitation));
                welcome = await guest.Join(name.Text.Trim());
            }
            if (!Hosting)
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
        if (s.Game == "bastion" && s.Phase == "play" && online != null)
        {
            var lineup = Bastion.Version == Bastion.NetworkVersion ? s.Lineup : null;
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
                var games = Catalog.Games.Where(g => g.Maximum >= s.Members.Length &&
                    (g.Id != "adventure" || customMap != null) &&
                    (g.Id != "bastion" || online != null)).ToArray();
                var other = games[(Array.IndexOf(games, game) + 1) % games.Length];
                var roomTitle = s.Game == "bastion" ? $"{game.Title}  ·  v{Bastion.NetworkVersion}" :
                    s.Map == null ? game.Title : MapLabel(s.Map);
                Add(ButtonFor(Text(roomTitle + "    ⇄    Сменить", 17),
                    () => Act("choose", game: other.Id)), 9);
            }
            else if (s.Map is { } level)
                Add(ButtonFor(Text(MapLabel(level) + "   ·   Сохранить в мои карты", 17), () => KeepMap(level)), 9);
            else Add(Text(s.Game == "bastion" ? $"{game.Title}  ·  v{Bastion.NetworkVersion}" : game.Title, 24, Frost, true), 14);
            if (s.Game == "bastion")
            {
                var pick = s.Members.Single(p => p.Id == me).Hero;
                HeroPicker(pick, i => Act("hero", i));
            }
            else Add(Text(game.Rules, 16, Dim), 8);
            bool siege = s.Game == "bastion";
            Add(Text($"Игроки  {s.Members.Length} / {game.Maximum}", 16, Gold), siege ? 7 : 13);
            foreach (var p in s.Members)
            {
                var row = new DockPanel();
                var tag = Text(p == s.Members[0] ? "Ведущий" : p.Ready ? "Готов" : "Ожидание", siege ? 15 : 16, p.Ready ? Frost : Dim);
                DockPanel.SetDock(tag, Dock.Right);
                row.Children.Add(tag);
                var name = p.Name + (p.Id == me ? "  (вы)" : "");
                if (siege)
                {
                    var hero = Bastion.Name(p.Hero);
                    row.ToolTip = $"{name}  ·  {hero}";
                    foreach (var label in new[] { Text(name, 15, p.Id == me ? Frost : null), Text(hero, 15, Dim) })
                    {
                        label.Width = 190;
                        label.TextWrapping = TextWrapping.NoWrap;
                        label.TextTrimming = TextTrimming.CharacterEllipsis;
                        row.Children.Add(label);
                    }
                }
                else row.Children.Add(Text(name, 17));
                Add(row, siege ? 0 : 3);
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
            Add(Text(s.Phase == "end" ? s.Message : s.Phase == "reveal" ? "Сравниваем руны…" :
                mine ? "Ваш ход" : "Ходит " + active.Name, 23, Frost), 18);
            if (game.Id == "adventure")
            {
                DrawAdventure(s, mine);
                if (s.Phase == "play") Notice.Text = s.Message;
            }
            else if (game.Id == "pairs")
            {
                Add(Text("Осталось ходов  " + s.Remaining, 17, Dim), 7);
                var cells = new UniformGrid { Columns = 4, Rows = 3, Height = 260 };
                for (int i = 0; i < s.Cards.Length; i++)
                {
                    int index = i;
                    var glyph = Text(Runes[s.Cards[i]], 36, s.Cards[i] > 0 ? Gold : Dim);
                    glyph.FontFamily = new FontFamily("Segoe UI Symbol");
                    var cell = ButtonFor(glyph, () => Act("move", index));
                    cell.Margin = new Thickness(4);
                    cell.IsHitTestVisible = cell.Focusable = mine && s.Cards[i] == 0;
                    cell.IsEnabled = mine || s.Cards[i] != 0;
                    if (s.Cards[i] != 0) cell.Background = Ink("#14616E");
                    cells.Children.Add(cell);
                }
                Add(cells, 12);
            }
            else
            {
                Add(Text("Камней в круге  " + s.Remaining, 19, Gold), 20);
                var gems = new UniformGrid { Columns = 7, Rows = 3, Height = 144 };
                for (int i = 0; i < 21; i++)
                {
                    var gem = Text(i < s.Remaining ? "◆" : "◇", 32, i < s.Remaining ? Frost : Ink("#556275"));
                    gem.HorizontalAlignment = HorizontalAlignment.Center;
                    gems.Children.Add(gem);
                }
                Add(gems, 12);
                var moves = new UniformGrid { Columns = 3 };
                foreach (var n in new[] { 1, 2, 3 })
                {
                    var b = ButtonFor($"Взять {n}", () => Act("move", n), true);
                    b.IsEnabled = mine && n <= s.Remaining;
                    b.Margin = new Thickness(4);
                    moves.Children.Add(b);
                }
                Add(moves, 10);
                if (s.Phase != "end") Add(Text(s.Message, 16, Dim), 6);
            }
            if (Hosting) Add(ButtonFor("Вернуться в лобби", () => Act("back")), 20);
        }
        Add(ButtonFor(Hosting ? "Закрыть комнату" : "Выйти из комнаты", () => _ = Leave()), 10);
    }
}
