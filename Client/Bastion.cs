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
    internal static readonly string[] Kinds = ["knight", "ranger", "mage"];
    private static readonly MapProject Project = new("StarfallBastion", "Бастион Зорепада", "realtime");
    internal static readonly MapRelease[] History = MapReleases.History(Project, Resource("Battle/versions.json"));
    // Network play uses the scenario compatible with the peer protocol. Archived builds remain playable solo.
    internal const string NetworkVersion = "0.2.0";
    internal static string Version { get; private set; } = NetworkVersion;
    private static Dictionary<string, byte[]> Files = Load(NetworkVersion);
    private static JsonElement Heroes = JsonSerializer.Deserialize<JsonElement>(Files["scenario.json"]).GetProperty("heroes");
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
        string[] names = version == "0.1.0" ? ["scenario.json", "arena.png", "heroes.png"] :
            ["scenario.json", "arena.png", "heroes.png", "music.mp3"];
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
            doc.RootElement.GetProperty("api").GetInt32() != 1) throw new InvalidDataException();
        return files;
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
        Heroes = JsonSerializer.Deserialize<JsonElement>(Files["scenario.json"]).GetProperty("heroes");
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
            (version == Bastion.NetworkVersion ? "1–4 игрока" : "Архив  ·  1 игрок"), 14, Frost));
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
        Add(Text("Защитите ядро от шести волн и одолейте Владыку разлома. У каждого игрока свой герой.", 17, Dim), 12);
        Add(ButtonFor("Играть одному", () => SoloPicker("knight")), 15);
        if (Bastion.Version != Bastion.NetworkVersion)
            Add(Text("Архивная версия для одиночной игры. Для сетевой комнаты выберите v" + Bastion.NetworkVersion, 15, Dim), 9);
        else if (configuration != null)
        {
            Add(ButtonFor("Создать комнату через интернет", () => _ = Enter(null, true, "bastion"), true));
            Add(ButtonFor("Войти по коду", JoinPage));
            Add(Text($"Выберите героя в лобби. Друзьям нужна совместимая сборка с картой v{Bastion.Version}.", 15, Dim), 9);
        }
        else Add(Text("Для игры по коду нужна сборка с Epic Online Services.", 15, Dim), 10);
        Add(ButtonFor("К библиотеке", ShowLibrary), 16);
    }

    private void HeroPicker(string selected, Action<int> pick)
    {
        var cards = new UniformGrid { Rows = 1, Columns = 3 };
        for (int i = 0; i < Bastion.Kinds.Length; i++)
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

    private void SoloPicker(string selected)
    {
        Begin("Выберите героя");
        HeroPicker(selected, i => SoloPicker(Bastion.Kinds[i]));
        Add(Text("Двигайтесь мышью или WASD. Герой атакует сам. Пробел активирует способность.", 17, Frost), 20);
        Add(ButtonFor("Начать игру", () =>
        {
            var player = new Member(Guid.NewGuid(), string.IsNullOrWhiteSpace(name.Text) ? "Странник" : name.Text.Trim(), true, selected);
            OpenBattle([player], player.Id, true);
        }, true), 18);
        Add(ButtonFor("Назад", BastionPage));
    }
}
