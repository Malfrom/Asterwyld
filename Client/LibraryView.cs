using System.IO;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using Microsoft.VisualBasic.FileIO;

namespace Asterwyld;

public partial class MainWindow
{
    private static readonly string mapRoot = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Asterwyld", "Maps");
    private readonly MapLibrary library = new(mapRoot);
    private string? selectedMapId;

    private static string RevisionLabel(string? version, string digest) =>
        (version == null ? "Локальная" : $"v{version}") + "  ·  " + digest[..8];
    private static string MapLabel(AdventureMap map) =>
        (map.Version == null ? "" : $"v{map.Version}  ·  ") + map.Title;

    private static AdventureMap ReadMap(string path)
    {
        using var file = File.OpenRead(path);
        if (file.Length > AdventureMap.MaxBytes)
            throw new RuleError($"Карта должна занимать не больше {AdventureMap.MaxBytes / 1024} КБ.");
        var bytes = new byte[(int)file.Length];
        file.ReadExactly(bytes);
        var map = AdventureMap.Parse(bytes);
        return map.Track == null ? map : map with { AudioData = MapLibrary.ReadTrack(Path.GetDirectoryName(path)!,map.Track) };
    }

    // The launcher runs either Game or Update. Only look in its sibling Maps folder.
    private void ImportInstalledMaps()
    {
        var marker = Path.Combine(mapRoot, ".imported");
        if (File.Exists(marker) || Environment.ProcessPath == null) return;
        var app = Directory.GetParent(Environment.ProcessPath);
        if (app?.Name is not ("Game" or "Update") || app.Parent == null) return;
        string source = Path.Combine(app.Parent.FullName, "Maps");
        if (!Directory.Exists(source) || File.GetAttributes(source).HasFlag(FileAttributes.ReparsePoint)) return;
        library.EnsureDirectory();
        foreach (var path in Directory.EnumerateFiles(source))
        {
            string ext = Path.GetExtension(path);
            if (!ext.Equals(MapExtension, StringComparison.OrdinalIgnoreCase) &&
                !ext.Equals(LegacyMapExtension, StringComparison.OrdinalIgnoreCase)) continue;
            try
            {
                if (!File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint))
                    library.Import(ReadMap(path));
            }
            catch (Exception ex) when (ex is RuleError or IOException or InvalidDataException or UnauthorizedAccessException)
            { /* An incomplete package must not prevent other maps from opening. */ }
        }
        using var done = new FileStream(marker, FileMode.CreateNew, FileAccess.Write);
    }

    private void KeepMap(AdventureMap map)
    {
        try
        {
            library.Import(map);
            Notice.Text = $"«{MapLabel(map)}» сохранена в «Моих картах».";
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException or RuleError)
        { Notice.Text = "Не удалось сохранить карту в библиотеку."; }
    }

    private bool ChooseEntry(MapEntry entry)
    {
        try
        {
            var data = library.LoadTrack(entry.Map);
            entry.Map.Track?.Verify(data);
            customMap = entry.Map with {AudioData=data};
            selectedMapId = entry.Id;
        }
        catch (Exception ex) when (ex is RuleError or IOException or InvalidDataException or UnauthorizedAccessException)
        {
            Notice.Text = "Не удалось открыть музыку. Проверьте файл music.wav этой версии.";
            return false;
        }
        chosen = Catalog.Find("adventure")!;
        Home();
        return true;
    }

    private static FrameworkElement PreviewLevel(AdventureMap map)
    {
        var preview = new UniformGrid { Rows = map.Rows.Length, Columns = map.Rows[0].Length,
            Width = 56, Height = 56, Margin = new Thickness(0,0,13,0) };
        var fills = new Dictionary<char,Brush>
        {
            ['.']=Ink("#38566A"), ['#']=Ink("#102236"), ['S']=Ink("#91EEE0"),
            ['E']=Ink("#FFDA8C"), ['*']=Ink("#B1D7FF"), ['^']=Ink("#D68C78")
        };
        foreach (var tile in map.Rows.SelectMany(row => row))
            preview.Children.Add(new Border { Background = fills.GetValueOrDefault(tile, Brushes.Transparent),
                Margin = new Thickness(.45), CornerRadius = new CornerRadius(.85) });
        return preview;
    }

    private void ShowLibrary()
    {
        Begin("Мои карты");
        Add(Text("Выберите версию карты. Новые версии показаны первыми.",16,Dim), 10);
        var items = new StackPanel();
        try
        {
            ImportInstalledMaps();
            var entries = library.List();
            foreach (var entry in entries) items.Children.Add(EntryRow(entry));
            if (entries.Count == 0)
                items.Children.Add(Text("В библиотеке пока нет карт.", 19, Frost));
        }
        catch (Exception ex) when (ex is IOException or InvalidDataException or UnauthorizedAccessException)
        { Notice.Text = "Не удалось открыть библиотеку. Проверьте права на папку карт."; }
        Add(new ScrollViewer { Content = items, MaxHeight = 348, HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Focusable = false }, 14);
        var actions = new UniformGrid { Columns = 2 };
        var open = ButtonFor("+  Из файла", LoadAdventure, true);
        open.Margin = new Thickness(0,0,5,0);
        actions.Children.Add(open);
        var git = ButtonFor("Поиск на GitHub", GitMaps);
        git.Margin = new Thickness(5,0,0,0);
        actions.Children.Add(git);
        Add(actions, 16);
        Add(ButtonFor("Назад", Home));
    }

    private FrameworkElement EntryRow(MapEntry entry)
    {
        var row = new DockPanel { Margin = new Thickness(0,0,3,0) };
        var map = entry.Map;
        var revision = RevisionLabel(map.Version, entry.Id);
        Button Tool(string icon, string label, Action click, Brush color)
        {
            var b = ButtonFor(icon, click);
            b.FontFamily = new FontFamily("Segoe MDL2 Assets");
            b.Foreground = color;
            b.Width = 46;
            b.Padding = new Thickness(0);
            b.Margin = new Thickness(7,7,0,0);
            b.ToolTip = label;
            AutomationProperties.SetName(b, label + " · " + map.Title + " · " + revision);
            DockPanel.SetDock(b, Dock.Right);
            return b;
        }
        row.Children.Add(Tool("\uE74D", "Удалить карту", () => RemoveEntry(entry), Ink("#FFC0B4")));
        row.Children.Add(Tool("\uE74E", "Сохранить копию в файл", () => SaveAdventure(map), Dim));
        var line = new DockPanel();
        line.Children.Add(PreviewLevel(map));
        var details = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        var title = Text(map.Title,20,Gold,true);
        title.TextWrapping = TextWrapping.NoWrap;
        title.TextTrimming = TextTrimming.CharacterEllipsis;
        details.Children.Add(title);
        details.Children.Add(Text(revision + (map.Track == null ? "" : "   ♪"), 15, Frost));
        details.Children.Add(Text($"{map.Rows[0].Length} × {map.Rows.Length}    ·    Цель {map.Goal}    ·    Ходы {map.Moves}",15,Dim));
        line.Children.Add(details);
        var play = ButtonFor(line, () => ChooseEntry(entry));
        play.ToolTip = $"{map.Title}  ·  {revision}";
        play.Padding = new Thickness(12,10,8,10);
        play.HorizontalContentAlignment = HorizontalAlignment.Stretch;
        if (selectedMapId == entry.Id) play.BorderBrush = Frost;
        AutomationProperties.SetName(play, "Выбрать карту " + play.ToolTip);
        row.Children.Add(play);
        return row;
    }

    private static void RecycleMap(string path) => FileSystem.DeleteDirectory(path,
        UIOption.OnlyErrorDialogs, RecycleOption.SendToRecycleBin, UICancelOption.ThrowException);

    private void RemoveEntry(MapEntry entry)
    {
        if (MessageBox.Show(this, $"Удалить «{entry.Map.Title}» из библиотеки?\n{RevisionLabel(entry.Map.Version, entry.Id)}\n\n" +
            $"В корзину Windows отправятся карта{(entry.Map.Track == null ? "" : ", её музыка")} и служебный файл из папки\n{entry.DirectoryPath}\n\n" +
            "Исходный файл, экспортированные копии и другие карты останутся на месте.",
            "Удалить карту", MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No) != MessageBoxResult.Yes)
            return;
        try
        {
            library.Delete(entry, RecycleMap);
            if (selectedMapId == entry.Id)
            {
                selectedMapId = null;
                customMap = null;
                if (chosen.Id == "adventure") chosen = Catalog.Games[0];
            }
            ShowLibrary();
            Notice.Text = "Карта и связанные с ней файлы перемещены в корзину.";
        }
        catch (OperationCanceledException) { Notice.Text = "Удаление отменено."; }
        catch (InvalidDataException ex) { Notice.Text = ex.Message; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        { Notice.Text = "Не удалось переместить карту в корзину. Проверьте доступ к файлам."; }
    }
}
