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
    private readonly Dictionary<string,string> chosenRevisions = new(StringComparer.OrdinalIgnoreCase);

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
            chosenRevisions.Remove(map.Title);
            Notice.Text = $"«{MapLabel(map)}» сохранена в «Моих картах».";
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException or RuleError)
        { Notice.Text = "Не удалось сохранить карту в библиотеку."; }
    }

    private AdventureMap? OpenEntry(MapEntry entry)
    {
        try
        {
            var data = library.LoadTrack(entry.Map);
            entry.Map.Track?.Verify(data);
            return entry.Map with { AudioData = data };
        }
        catch (Exception ex) when (ex is RuleError or IOException or InvalidDataException or UnauthorizedAccessException)
        {
            Notice.Text = "Не удалось открыть музыку. Проверьте файл music.wav этой версии.";
            return null;
        }
    }

    private void SelectInstalled(MapEntry entry)
    {
        selectedBattle = null;
        chosenRevisions.Remove(entry.Map.Title);
        ShowHome(entry);
        if (customMap != null && Notice.Text.Length == 0)
            Notice.Text = $"Карта добавлена. Выбрана {RevisionLabel(customMap.Version, selectedMapId!)}.";
    }

    private void ChooseEntry(MapEntry entry)
    {
        if (OpenEntry(entry) is not { } map) return;
        selectedBattle = null;
        chosenRevisions[map.Title] = entry.Id;
        selectedMapId = entry.Id;
        customMap = map;
        Home();
    }

    private static FrameworkElement PreviewLevel(AdventureMap map)
    {
        var preview = new UniformGrid { Rows = map.Rows.Length, Columns = map.Rows[0].Length,
            Width = 68, Height = 68, Margin = new Thickness(0,0,17,0) };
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

    private void ChangeRoomMap()
    {
        if (!Hosting || playingAction || state?.Phase != "lobby") return;
        editing = true;
        Begin("Сменить карту");
        Add(Text("После смены карты игрокам нужно будет снова подтвердить готовность.",16,Dim), 10);
        ShowMaps(inLobby: true);
        Add(ButtonFor("Назад", () => { editing = false; RenderRoom(); }), 16);
    }

    private void SelectRoomMap(MapEntry entry)
    {
        if (entry.Id == selectedMapId) { editing = false; RenderRoom(); return; }
        if (OpenEntry(entry) is not { } map) return;
        editing = false;
        RenderRoom();
        Act("choose", replacement: entry with { Map = map });
    }

    private void ShowMaps(bool inLobby, MapEntry? installed = null)
    {
        IReadOnlyList<MapGroup> groups = [];
        MapRelease[] battles = [];
        try
        {
            ImportInstalledMaps();
            groups = library.Groups();
            if (!inLobby) battles = Bastion.History.Where(library.HasBattle).ToArray();
        }
        catch (Exception ex) when (ex is IOException or InvalidDataException or UnauthorizedAccessException)
        { Notice.Text = "Не удалось открыть библиотеку. Проверьте права на папку карт."; }

        MapEntry Current(MapGroup group) => inLobby && group.Revisions.Any(e => e.Id == selectedMapId)
            ? group.Select(selectedMapId) : group.Select(chosenRevisions.GetValueOrDefault(group.Title));
        var battleVersion = battles.FirstOrDefault(b => b.Version == chosenBattleVersion) ?? battles.FirstOrDefault();
        if (battleVersion != null)
        {
            try { Bastion.Select(library,battleVersion); }
            catch (Exception ex) when (MapError(ex))
            {
                Notice.Text = "Не удалось открыть «Бастион Зорепада». Проверьте архив карты.";
                battleVersion = null;
            }
        }
        if (!inLobby && (selectedBattle != null || groups.Count == 0))
        {
            selectedBattle = battleVersion;
            customMap = null;
            selectedMapId = null;
        }
        if (!inLobby && selectedBattle == null)
        {
            var title = installed?.Map.Title ?? customMap?.Title;
            var group = groups.FirstOrDefault(g => string.Equals(g.Title, title, StringComparison.OrdinalIgnoreCase))
                ?? groups.FirstOrDefault();
            // Among different copies with the same highest version, prefer the one just added.
            if (installed != null && group != null && group.Revisions[0].Map.Version == installed.Map.Version &&
                group.Revisions.Any(e => e.Id == installed.Id))
                chosenRevisions[group.Title] = installed.Id;
            var active = group == null ? null : Current(group);
            if (active?.Id != selectedMapId)
            {
                customMap = active == null ? null : OpenEntry(active);
                selectedMapId = customMap == null ? null : active!.Id;
            }
        }
        var header = new DockPanel();
        var previewMap = inLobby ? state?.Map : customMap;
        if (!inLobby && selectedBattle is { } activeBattle)
        {
            var toggle = PreviewButton(() => ShowInstalledBattle(activeBattle));
            DockPanel.SetDock(toggle, Dock.Right);
            header.Children.Add(toggle);
        }
        else if (previewMap != null && groups.Count > 0)
        {
            var toggle = PreviewButton(previewMap);
            DockPanel.SetDock(toggle, Dock.Right);
            header.Children.Add(toggle);
        }
        if (!inLobby)
        {
            var players = Text(selectedBattle != null && selectedBattle.Version != Bastion.NetworkVersion ? "1 игрок" : "1–8 игроков", 15, Dim);
            players.Margin = new Thickness(0,0,16,0);
            DockPanel.SetDock(players, Dock.Right);
            header.Children.Add(players);
        }
        int count = groups.Count + (battleVersion == null ? 0 : 1);
        header.Children.Add(Text($"Мои карты  ·  {count}", 19, Gold, true));
        Add(header, 14);
        if (count == 0)
        {
            var hint = Text(inLobby ? "В библиотеке нет других карт." :
                "Найдите карту на GitHub или добавьте её из файла. Для входа по приглашению карта не нужна.", 17, Dim);
            Add(new Border { Child = hint, Padding = new Thickness(18), Background = Ink("#BD102237"),
                CornerRadius = new CornerRadius(5), MinHeight = 100 }, 10);
            return;
        }
        var items = new StackPanel();
        var pane = new ScrollViewer { Content = items, MaxHeight = inLobby ? 460 : 300,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Focusable = false };
        pane.Resources[typeof(ScrollBar)] = FindResource("MapScrollBar");
        if (battleVersion != null)
            items.Children.Add(BattleRow(battles,battleVersion));
        foreach (var group in groups)
        {
            var entry = Current(group);
            var row = EntryRow(group, entry, inLobby);
            items.Children.Add(row);
            if (entry.Id == selectedMapId)
                row.Loaded += (_,_) => row.BringIntoView();
        }
        Add(pane, 3);
    }

    private FrameworkElement EntryRow(MapGroup group, MapEntry entry, bool inLobby)
    {
        var row = new DockPanel { Margin = new Thickness(0,0,3,0) };
        var map = entry.Map;
        var revision = RevisionLabel(map.Version, entry.Id);
        Button Tool(string icon, string label, Action click, Brush color) =>
            LibraryTool(icon,label,click,color,map.Title + " · " + revision);
        if (!inLobby)
        {
            row.Children.Add(Tool("\uE74D", "Удалить карту", () => RemoveEntry(entry), Ink("#FFC0B4")));
            row.Children.Add(Tool("\uE74E", "Сохранить копию в файл", () => SaveAdventure(map), Dim));
        }
        var line = new DockPanel();
        bool selected = selectedMapId == entry.Id;
        if (selected)
        {
            var check = Text("\uE73E", 19, Frost);
            check.VerticalAlignment = VerticalAlignment.Top;
            check.Margin = new Thickness(8,4,0,0);
            check.FontFamily = new FontFamily("Segoe MDL2 Assets");
            DockPanel.SetDock(check, Dock.Right);
            line.Children.Add(check);
        }
        line.Children.Add(PreviewLevel(map));
        var details = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        var title = Text(map.Title,21,selected ? Gold : Brushes.WhiteSmoke,true);
        title.TextWrapping = TextWrapping.NoWrap;
        title.TextTrimming = TextTrimming.CharacterEllipsis;
        details.Children.Add(title);
        details.Children.Add(Text($"{map.Rows[0].Length} × {map.Rows.Length}     ·     Цель {map.Goal}     ·     Ходы {map.Moves}",16,Dim));
        details.Margin = new Thickness(0,0,0,37);
        line.Children.Add(details);
        var play = ButtonFor(line, () =>
        {
            if (inLobby) SelectRoomMap(entry);
            else ChooseEntry(entry);
        });
        play.ToolTip = $"{map.Title}  ·  {revision}";
        play.Padding = new Thickness(14,4,14,4);
        play.HorizontalContentAlignment = HorizontalAlignment.Stretch;
        if (selected) { play.BorderBrush = Frost; play.Background = Ink("#E3133949"); }
        AutomationProperties.SetName(play, "Выбрать карту " + play.ToolTip);
        var card = new Grid();
        card.Children.Add(play);
        var versions = new DockPanel { VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(100,0,14,6) };
        if (!inLobby) versions.Children.Add(UpdateButton(group));
        versions.Children.Add(RevisionPicker(group,entry,inLobby));
        card.Children.Add(versions);
        row.Children.Add(card);
        return row;
    }

    private ComboBox RevisionPicker(MapGroup group, MapEntry entry, bool inLobby)
    {
        static string Label(MapEntry item) => (item.Map.Track == null ? "" : "♪  ") + RevisionLabel(item.Map.Version,item.Id);
        var picker = new ComboBox
        {
            Style = (Style)FindResource("MapRevision"),
            ItemsSource = group.Revisions.Select(Label).ToArray(),
            VerticalAlignment = VerticalAlignment.Bottom,
            Height = 32,
            ToolTip = "Версия карты  ·  " + Label(entry)
        };
        picker.Resources[typeof(ScrollBar)] = FindResource("MapScrollBar");
        AutomationProperties.SetName(picker, "Версия карты " + group.Title);
        int original = group.Revisions.TakeWhile(e => e.Id != entry.Id).Count();
        picker.SelectedIndex = original;
        void ApplyChoice()
        {
            int index = picker.SelectedIndex;
            if (index < 0 || index == original) return;
            var next = group.Revisions[index];
            PlayClick();
            if (inLobby) SelectRoomMap(next);
            else ChooseEntry(next);
            if (selectedMapId != next.Id) picker.SelectedIndex = original;
        }
        picker.DropDownOpened += (_,_) => PlayClick();
        picker.DropDownClosed += (_,_) => ApplyChoice();
        picker.SelectionChanged += (_,_) => { if (!picker.IsDropDownOpen) ApplyChoice(); };
        picker.PreviewKeyDown += (_,e) =>
        {
            if (!picker.IsDropDownOpen && e.Key is System.Windows.Input.Key.Up or System.Windows.Input.Key.Down)
            {
                picker.IsDropDownOpen = true;
                e.Handled = true;
            }
        };
        return picker;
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
            if (mapUpdates.TryGetValue(entry.Map.Title,out var update) && update.InstalledId == entry.Id &&
                downloads.TryGetValue(entry.Map.Title,out var download)) download.Cancel();
            if (chosenRevisions.GetValueOrDefault(entry.Map.Title) == entry.Id)
                chosenRevisions.Remove(entry.Map.Title);
            Home();
            Notice.Text = "Карта и связанные с ней файлы перемещены в корзину.";
        }
        catch (OperationCanceledException) { Notice.Text = "Удаление отменено."; }
        catch (InvalidDataException ex) { Notice.Text = ex.Message; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        { Notice.Text = "Не удалось переместить карту в корзину. Проверьте доступ к файлам."; }
    }
}
