using System.IO;
using System.IO.Compression;
using System.Text.Json;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Asterwyld;

// Only the pinned data archive is read as a map. All executable resources belong to the client.
internal static class Bastion
{
    private static readonly string[] LegacyKinds = ["knight", "ranger", "mage"];
    internal static bool IsSiege(string version) => version is NetworkVersion or "0.5.1" or "0.5.0" or "0.4.0" or "0.3.0";
    internal static IReadOnlyList<string> Kinds => IsSiege(Version) ? Catalog.Heroes : LegacyKinds;
    private static readonly MapProject Project = new("StarfallBastion", "Бастион Зорепада", "realtime");
    internal static readonly MapRelease[] History = MapReleases.History(Project, Resource("Battle/versions.json"));
    // Network play uses the scenario compatible with the peer protocol. Archived builds remain playable solo.
    internal const string NetworkVersion = "0.5.2";
    internal static string Version { get; private set; } = NetworkVersion;
    private static Dictionary<string, byte[]> Files = Load(NetworkVersion);
    private static JsonElement Heroes = ReadHeroes(Files);
    internal static string? HiddenHero { get; private set; }
    internal static string Name(string kind) => Heroes.GetProperty(kind).GetProperty("name").GetString()!;
    internal static string Detail(string kind) => Heroes.GetProperty(kind).GetProperty("description").GetString()!;
    internal static Stream? Open(string file) => Files.TryGetValue(file, out var data) ?
        new MemoryStream(data, writable: false) : typeof(Bastion).Assembly.GetManifestResourceStream("Battle/" + file);

    private static byte[] Resource(string name)
    {
        var app = typeof(Bastion).Assembly;
        var key = app.GetManifestResourceNames().Single(n => n.Replace('\\','/') == name);
        using var stream = app.GetManifestResourceStream(key)!;
        var bytes = new byte[stream.Length];
        stream.ReadExactly(bytes);
        return bytes;
    }

    private static Dictionary<string,byte[]> Load(string version)
    {
        var release = History.Single(r => r.Version == version);
        var data = Resource($"Battle/Maps/{version}/map.zip");
        release.Verify(data);
        using var source = new MemoryStream(data, writable:false);
        using var archive = new ZipArchive(source);
        var files = new Dictionary<string,byte[]>();
        var names = new List<string> { "scenario.json", "arena.png", "heroes.png" };
        if (version != "0.1.0") names.Add("music.mp3");
        if (IsSiege(version)) names.AddRange(["roster.json", "goods.json", "campaign.json"]);
        foreach (var name in names)
        {
            var entry = archive.GetEntry(name) ?? throw new InvalidDataException();
            if (entry.Length is <= 0 or > 8388608) throw new InvalidDataException();
            using var input = entry.Open();
            var bytes = new byte[(int)entry.Length];
            input.ReadExactly(bytes);
            files.Add(name, bytes);
        }
        using var doc = JsonDocument.Parse(files["scenario.json"]);
        if (doc.RootElement.GetProperty("version").GetString() != version ||
            doc.RootElement.GetProperty("api").GetInt32() != 1 ||
            (IsSiege(version) && !doc.RootElement.GetProperty("siege").GetBoolean()))
            throw new InvalidDataException();
        return files;
    }

    private static JsonElement ReadHeroes(Dictionary<string,byte[]> files)
    {
        HiddenHero = null;
        if (!files.TryGetValue("roster.json", out var data))
            return JsonSerializer.Deserialize<JsonElement>(files["scenario.json"]).GetProperty("heroes");
        var roster = JsonSerializer.Deserialize<JsonElement>(data);
        if (!roster.GetProperty("selectable").EnumerateArray().Select(id => id.GetString()).SequenceEqual(Catalog.Heroes))
            throw new InvalidDataException("Список героев не совпадает с версией протокола.");
        if (roster.TryGetProperty("draft", out var draft))
            HiddenHero = draft.GetProperty("hidden").GetString();
        return roster.GetProperty("heroes");
    }

    private static BitmapImage Image(string file, int width)
    {
        using var stream = Open(file);
        var bitmap = new BitmapImage();
        bitmap.BeginInit();
        bitmap.StreamSource = stream;
        bitmap.CacheOption = BitmapCacheOption.OnLoad;
        bitmap.DecodePixelWidth = width;
        bitmap.EndInit();
        bitmap.Freeze();
        return bitmap;
    }
    internal static BitmapImage Arena { get; private set; } = Image("arena.png", 960);
    internal static BitmapImage Portraits { get; private set; } = Image("heroes.png", 648);
    internal static void Select(string version)
    {
        if (Version == version) return;
        Files = Load(version);
        Heroes = ReadHeroes(Files);
        Arena = Image("arena.png", 960);
        Portraits = Image("heroes.png", 648);
        Version = version;
    }
}

public partial class MainWindow
{
    private FrameworkElement BastionEntry(string version)
    {
        var line = new DockPanel();
        line.Children.Add(new Image { Source = Bastion.Arena, Stretch = Stretch.UniformToFill,
            Width = 96, Height = 60, Margin = new Thickness(0,0,15,0) });
        var details = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        details.Children.Add(Text("Бастион Зорепада", 22, Gold, true));
        details.Children.Add(Text($"v{version}  ·  Оборона  ·  " +
            (version == Bastion.NetworkVersion ? "1–8 игроков" : "Архив  ·  1 игрок"), 14, Frost));
        line.Children.Add(details);
        var play = ButtonFor(line, () => { Bastion.Select(version); BastionPage(); });
        play.HorizontalContentAlignment = HorizontalAlignment.Stretch;
        AutomationProperties.SetName(play, "Бастион Зорепада " + version);
        return play;
    }

    private void BastionPage()
    {
        Begin("Бастион Зорепада");
        Add(Text("Версия " + Bastion.Version, 16, Frost), 5);
        Add(new Border { Height = 184, BorderBrush = Gold, BorderThickness = new Thickness(1),
            Background = new ImageBrush(Bastion.Arena) { Stretch = Stretch.UniformToFill } }, 15);
        Add(Text(Bastion.IsSiege(Bastion.Version) ? Catalog.Find("bastion")!.Rules :
            "Защитите ядро от шести волн и одолейте Владыку разлома.", 17, Dim), 12);
        Add(ButtonFor("Играть одному", () => SoloPicker(Bastion.Kinds[0])), 15);
        if (Bastion.Version != Bastion.NetworkVersion)
            Add(Text("Архивная версия для одиночной игры. Для сетевой комнаты выберите v" + Bastion.NetworkVersion, 15, Dim), 9);
        else if (configuration != null)
        {
            Add(ButtonFor("Создать комнату через интернет", () => _ = Enter(null, true, "bastion"), true));
            Add(ButtonFor("Войти по коду", JoinPage));
            Add(Text($"Выбор героев пройдёт после старта. Друзьям нужна совместимая сборка с картой v{Bastion.Version}.", 15, Dim), 9);
        }
        else Add(Text("Для игры по коду нужна сборка с Epic Online Services.", 15, Dim), 10);
        Add(ButtonFor("К библиотеке", ShowLibrary), 16);
    }

    private void HeroPicker(string selected, Action<int> pick, bool solo = false)
    {
        if (Bastion.IsSiege(Bastion.Version))
        {
            SiegePicker(selected, pick, solo);
            return;
        }
        var cards = new UniformGrid { Rows = 1, Columns = 3 };
        for (int i = 0; i < Bastion.Kinds.Count; i++)
        {
            int index = i;
            string kind = Bastion.Kinds[i], label = Bastion.Name(kind);
            var active = selected == kind;
            var content = new StackPanel();
            var picture = new ImageBrush(Bastion.Portraits)
            {
                ViewboxUnits = BrushMappingMode.RelativeToBoundingBox,
                Viewbox = new Rect(i/3d, .045, 1/3d, .32),
                Stretch = Stretch.UniformToFill
            };
            content.Children.Add(new Border { Background = picture, Width = 140, Height = 81 });
            var text = Text((active ? "✓  " : "") + label, 17, active ? Gold : Dim, true);
            text.HorizontalAlignment = HorizontalAlignment.Center;
            text.Margin = new Thickness(0,3,0,0);
            content.Children.Add(text);
            var button = ButtonFor(content, () => { if (!active) pick(index); });
            button.Padding = new Thickness(3);
            button.Margin = new Thickness(3,0,3,0);
            button.BorderBrush = active ? Gold : Ink("#59718C");
            button.ToolTip = Bastion.Detail(kind);
            AutomationProperties.SetName(button, label);
            cards.Children.Add(button);
        }
        Add(cards, 12);
        Add(Text(Bastion.Detail(selected), 15, Dim), 6);
    }

    private void SiegePicker(string selected, Action<int> pick, bool solo)
    {
        const int row = 36;
        int visible = solo ? 9 : 3;
        var cards = new UniformGrid { Columns = 2 };
        var list = new ScrollViewer
        {
            Content = cards, Height = visible * row,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
            VerticalScrollBarVisibility = ScrollBarVisibility.Visible
        };
        AutomationProperties.SetName(list, "Выбор героя");
        for (int i = 0; i < Bastion.Kinds.Count; ++i)
        {
            if (Bastion.Kinds[i] == Bastion.HiddenHero) continue;
            int index = i;
            string kind = Bastion.Kinds[i], label = Bastion.Name(kind);
            bool active = kind == selected;
            var line = new DockPanel();
            var face = new ImageBrush(Bastion.Portraits)
            {
                ViewboxUnits = BrushMappingMode.RelativeToBoundingBox,
                Viewbox = new Rect(i % 5 / 5d, i / 5 / 5d, .2, .2),
                Stretch = Stretch.UniformToFill
            };
            line.Children.Add(new Border { Background = face, Width = 27, Height = 27, Margin = new Thickness(0,0,6,0) });
            var number = Text(active ? "✓" : (i + 1).ToString("00"), 14, active ? Gold : Frost);
            number.Width = 29;
            line.Children.Add(number);
            var title = Text(label.Split(',')[0], 15, active ? Gold : Brushes.WhiteSmoke);
            title.TextWrapping = TextWrapping.NoWrap;
            title.TextTrimming = TextTrimming.CharacterEllipsis;
            line.Children.Add(title);
            var button = ButtonFor(line, () => { if (!active) pick(index); });
            button.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            button.MinHeight = button.Height = row - 4;
            button.Margin = new Thickness(2);
            button.Padding = new Thickness(8,0,5,0);
            var hint = Text(label + "\n" + Bastion.Detail(kind), 15, Brushes.Black);
            hint.MaxWidth = 340;
            button.ToolTip = hint;
            AutomationProperties.SetName(button, label + (active ? " (выбран)" : ""));
            if (active)
            {
                button.BorderBrush = Gold;
                button.Background = Ink("#D3133949");
                list.Loaded += (_,_) => list.ScrollToVerticalOffset(Math.Max(0, index / 2 - visible / 2) * row);
            }
            cards.Children.Add(button);
        }
        Add(list, 10);
        var detail = Text($"{Bastion.Name(selected)}  ·  {Bastion.Detail(selected)}", 15, Dim);
        Add(new ScrollViewer { Content = detail, MaxHeight = solo ? 110 : 42,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto }, 6);
    }

    private void SoloPicker(string selected)
    {
        Begin(Bastion.HiddenHero == null ? "Выберите героя" : "Герои · выбор после старта");
        HeroPicker(selected, i => SoloPicker(Bastion.Kinds[i]), solo: true);
        if (!Bastion.IsSiege(Bastion.Version))
            Add(Text("Двигайтесь мышью или WASD. Герой атакует сам. Пробел активирует способность.", 17, Frost), 20);
        Add(ButtonFor("Начать игру", () =>
        {
            var player = new Member(Guid.NewGuid(), string.IsNullOrWhiteSpace(name.Text) ? "Странник" : name.Text.Trim(), true, selected);
            OpenBattle([player], player.Id, true);
        }, true), 18);
        Add(ButtonFor("Назад", BastionPage));
    }
}
