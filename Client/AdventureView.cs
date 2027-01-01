using System.IO;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using Microsoft.Win32;

namespace Asterwyld;

public partial class MainWindow
{
    private const string MapExtension = ".asterwyld";
    private const string LegacyMapExtension = ".runehall";
    private const string OpenMapFilter = $"Карты Asterwyld (*{MapExtension}, *{LegacyMapExtension}, *.zip)|*{MapExtension};*{LegacyMapExtension};*.zip";
    private const string SaveMapFilter = $"Карты Asterwyld (*{MapExtension})|*{MapExtension}";

    private void LoadAdventure()
    {
        var dialog = new OpenFileDialog
        {
            Title = "Добавить карту в библиотеку", Filter = OpenMapFilter, DefaultExt = MapExtension, CheckFileExists = true
        };
        if (dialog.ShowDialog(this) != true) return;
        try
        {
            var extension = Path.GetExtension(dialog.FileName);
            if (extension.Equals(".zip",StringComparison.OrdinalIgnoreCase))
            {
                using var source = File.OpenRead(dialog.FileName);
                var match = Bastion.History.FirstOrDefault(r => r.Bytes == source.Length)
                    ?? throw new RuleError("Выберите опубликованный архив «Бастиона Зорепада».");
                var bytes = new byte[match.Bytes];
                source.ReadExactly(bytes);
                library.InstallBattle(match,bytes);
                SelectInstalledBattle(match);
                return;
            }
            if (!extension.Equals(MapExtension, StringComparison.OrdinalIgnoreCase) &&
                !extension.Equals(LegacyMapExtension, StringComparison.OrdinalIgnoreCase))
                throw new RuleError($"Выберите файл с расширением {MapExtension} или {LegacyMapExtension}.");
            SelectInstalled(library.Import(ReadMap(dialog.FileName)));
        }
        catch (RuleError e) { Notice.Text = e.Message; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidDataException)
        {
            Notice.Text = "Проверьте доступ к карте и наличие music.wav рядом с файлом карты с музыкой.";
        }
    }

    private void SaveAdventure(AdventureMap map)
    {
        if (map.Track != null)
        {
            var folder = new OpenFolderDialog { Title = "Куда сохранить папку с картой и музыкой?" };
            if (folder.ShowDialog(this) != true) return;
            try
            {
                var location = library.ExportWithTrack(map,folder.FolderName);
                Notice.Text = $"Карта и музыка сохранены в папке {Path.GetFileName(location)}.";
            }
            catch (Exception ex) when (ex is RuleError or IOException or InvalidDataException or UnauthorizedAccessException)
            { Notice.Text = ex is RuleError ? ex.Message : "Не удалось сохранить карту и музыку. Выберите другую папку."; }
            return;
        }
        var dialog = new SaveFileDialog
        {
            Title = "Сохранить карту", Filter = SaveMapFilter, FileName = "Asterwyld-map-" +
                (map.Version == null ? "" : $"v{map.Version}-") +
                Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(MapTransfer.Encode(map)))[..8] + MapExtension,
            DefaultExt = MapExtension, AddExtension = true, OverwritePrompt = true
        };
        if (dialog.ShowDialog(this) != true) return;
        try
        {
            if (!Path.GetExtension(dialog.FileName).Equals(MapExtension, StringComparison.OrdinalIgnoreCase))
                throw new RuleError($"Укажите расширение {MapExtension} для файла карты.");
            if (Path.GetFullPath(dialog.FileName).StartsWith(mapRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new RuleError("Для экспорта выберите папку за пределами библиотеки.");
            var bytes = MapTransfer.Encode(map);
            AdventureMap.Parse(bytes);
            File.WriteAllBytes(dialog.FileName, bytes);
            Notice.Text = "Карта сохранена.";
        }
        catch (RuleError e) { Notice.Text = e.Message; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Notice.Text = "Не удалось сохранить карту. Попробуйте выбрать другую папку.";
        }
    }

    private void DrawAdventure(Board s, bool mine)
    {
        if (s.Map is not { } map) return;
        var stats = new DockPanel();
        var gems = Text($"Кристаллы  {s.Collected}/{map.Goal}", 16, Gold);
        var moves = Text($"Ходов осталось  {s.Remaining}", 16, Frost);
        foreach (var label in new[] { gems, moves })
        {
            DockPanel.SetDock(label, Dock.Right);
            label.Margin = new Thickness(14, 0, 0, 0);
            stats.Children.Add(label);
        }
        var title = Text(MapLabel(map), 17, null, true);
        title.TextWrapping = TextWrapping.NoWrap;
        title.TextTrimming = TextTrimming.CharacterEllipsis;
        title.ToolTip = MapLabel(map);
        stats.Children.Add(title);
        Add(stats, 6);

        var symbols = new FontFamily("Segoe UI Symbol");
        var tiles = new Dictionary<char, (string Icon, string Label, Brush Color)>
        {
            ['@'] = ("●", "Герой", Brushes.White),
            ['S'] = ("S", "Старт", Dim),
            ['E'] = ("E", "Выход", Ink("#A8F5A0")),
            ['*'] = ("◆", "Кристалл", Gold),
            ['#'] = ("▦", "Стена", Dim),
            ['.'] = ("·", "Пол", Dim),
            ['^'] = ("▲", $"Ловушка +{map.TrapCost}", Ink("#FFA794")),
            ['+'] = ("□", "Ваш ход", Frost)
        };
        int rows = map.Rows.Length, cols = map.Rows[0].Length;
        int side = Math.Min(52, 270 / rows);
        var grid = new UniformGrid
        {
            Rows = rows, Columns = cols, Width = side * cols, Height = side * rows,
            HorizontalAlignment = HorizontalAlignment.Center
        };
        var cleared = s.Cleared.Split(',', StringSplitOptions.RemoveEmptyEntries).Select(int.Parse).ToHashSet();
        var wall = Ink("#37465B");
        var floor = Ink("#0C1C30");
        var hero = Ink("#795727");
        var target = Ink("#12515B");
        var edge = Ink("#30475C");
        for (int i = 0; i < rows * cols; i++)
        {
            int index = i, row = i / cols, col = i % cols;
            char terrain = cleared.Contains(index) ? '.' : map.Rows[row][col];
            bool here = s.Position == index;
            var tile = tiles[here ? '@' : terrain];
            var icon = Text(tile.Icon, Math.Min(28, side * 0.58), tile.Color);
            icon.FontFamily = symbols;
            icon.FontWeight = FontWeights.SemiBold;
            icon.HorizontalAlignment = HorizontalAlignment.Center;
            string hint = here ? $"Герой · {tiles[terrain].Label}" : tile.Label;
            if (mine && s.Phase == "play" && map.CanMove(s.Position, index))
            {
                var button = ButtonFor(icon, () => Act("move", index));
                button.MinHeight = 0;
                button.Margin = new Thickness(1);
                button.Padding = new Thickness(0);
                button.Background = target;
                button.BorderBrush = Frost;
                button.BorderThickness = new Thickness(2);
                button.ToolTip = hint;
                AutomationProperties.SetName(button, $"Перейти · {hint}, строка {row + 1}, столбец {col + 1}");
                grid.Children.Add(button);
            }
            else
            {
                grid.Children.Add(new Border
                {
                    Child = icon, ToolTip = hint, Margin = new Thickness(1), CornerRadius = new CornerRadius(4),
                    Background = here ? hero : terrain == '#' ? wall : floor,
                    BorderBrush = here ? Gold : edge, BorderThickness = new Thickness(1)
                });
            }
        }
        Add(grid, 6);

        var legend = new UniformGrid { Rows = 2, Columns = 4 };
        foreach (var tile in tiles.Values)
        {
            var item = new StackPanel { Orientation = Orientation.Horizontal };
            var symbol = Text(tile.Icon, 16, tile.Color);
            symbol.FontFamily = symbols;
            symbol.Width = 22;
            item.Children.Add(symbol);
            item.Children.Add(Text(tile.Label, 14));
            legend.Children.Add(item);
        }
        Add(legend, 5);
    }
}
