using System.IO;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Asterwyld;

public partial class MainWindow
{
    private readonly string previewFile = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Asterwyld", "preview.txt");
    private bool previewExpanded;
    private CancellationTokenSource? arenaLoad;
    private (string Hash, BitmapSource Picture)? lastArena;

    private void HidePreview()
    {
        arenaLoad?.Cancel();
        arenaLoad = null;
        ArenaZoom.Visibility = Visibility.Collapsed;
        MenuLayer.IsEnabled = true;
        ArenaPicture.Source = null;
        ArenaPanel.Visibility = Visibility.Collapsed;
        PreviewCard.Visibility = Visibility.Collapsed;
    }

    private async Task ShowArena(string commit, MapProject map, MapRelease release)
    {
        var image = release.Image!;
        ArenaPanel.Visibility = Visibility.Visible;
        ArenaStatus.Text = "Загружаем изображение карты…";
        ArenaStatus.Visibility = Visibility.Visible;
        ArenaButton.Visibility = Visibility.Collapsed;
        using var request = CancellationTokenSource.CreateLinkedTokenSource(mapLifetime.Token);
        request.CancelAfter(TimeSpan.FromSeconds(25));
        arenaLoad = request;
        try
        {
            BitmapSource picture;
            if (lastArena is { } cached && cached.Hash == image.Sha256)
                picture = cached.Picture;
            else
            {
                var bytes = await MapReleases.ReadImage(commit,map,release,request.Token);
                picture = await Task.Run(() =>
                {
                    using var stream = new MemoryStream(bytes, writable:false);
                    var source = new PngBitmapDecoder(stream,BitmapCreateOptions.IgnoreColorProfile,
                        BitmapCacheOption.OnLoad).Frames[0];
                    source.Freeze();
                    return source;
                },request.Token);
            }
            if (arenaLoad != request) return;
            lastArena = (image.Sha256,picture);
            ArenaPicture.Source = picture;
            ArenaStatus.Visibility = Visibility.Collapsed;
            ArenaButton.Visibility = Visibility.Visible;
        }
        catch (Exception ex) when (MapError(ex) || ex is FileFormatException or NotSupportedException or
            ArgumentException or System.Runtime.InteropServices.COMException)
        {
            if (arenaLoad == request)
                ArenaStatus.Text = "Изображение недоступно. Сверните и откройте превью, чтобы попробовать снова.";
        }
        finally { if (arenaLoad == request) arenaLoad = null; }
    }

    private void OpenArena(object sender, RoutedEventArgs e)
    {
        if (ArenaPicture.Source == null) return;
        ArenaZoom.Visibility = Visibility.Visible;
        MenuLayer.IsEnabled = false;
        ArenaClose.Focus();
    }

    private void CloseArena(object sender, RoutedEventArgs e)
    {
        ArenaZoom.Visibility = Visibility.Collapsed;
        MenuLayer.IsEnabled = true;
        ArenaButton.Focus();
    }

    private bool LoadPreviewPreference()
    {
        try
        {
            var file = new FileInfo(previewFile);
            return file.Exists && file.Length <= 16 && File.ReadAllText(file.FullName) == "shown";
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return false; }
    }

    private Button PreviewButton(AdventureMap map) => PreviewButton(() => ShowPreview(map));

    private Button PreviewButton(Action show)
    {
        var button = new Button { Padding = new Thickness(12,4,12,4), MinHeight = 32, Width = 166,
            FontSize = 15, Foreground = Frost };
        button.Click += (_,_) => Toggle();
        Refresh();
        return button;

        void Refresh()
        {
            button.Content = previewExpanded ? "Свернуть превью" : "Показать превью";
            if (previewExpanded) show();
            else HidePreview();
        }

        void Toggle()
        {
            previewExpanded = !previewExpanded;
            Refresh();
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(previewFile)!);
                File.WriteAllText(previewFile, previewExpanded ? "shown" : "hidden");
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            { Notice.Text = "Не удалось сохранить настройку превью. Она действует до закрытия игры."; }
        }
    }

    private static readonly (char Code, string Label)[] Legend =
    [
        ('S',"Старт"), ('E',"Выход"), ('*',"Кристалл"), ('^',"Ловушка"), ('#',"Стена"), ('.',"Проход")
    ];

    private void ShowSummary(string title, string? version, MapSummary summary, bool field)
    {
        PreviewTitle.Text = title;
        PreviewVersion.Text = version == null ? "Локальная" : $"v{version}";
        PreviewVersion.ToolTip = PreviewVersion.Text;
        PreviewDescription.Text = summary.Description;
        PreviewObjective.Text = summary.Objective;
        PreviewRules.Text = summary.Rules;
        PreviewBoard.Visibility = field ? Visibility.Visible : Visibility.Collapsed;
        PreviewCard.Visibility = Visibility.Visible;
        PreviewScroll.ScrollToTop();
    }

    private void ShowPreview(AdventureMap map)
    {
        ShowSummary(map.Title,map.Version,MapSummary.For(map),true);
        int width = map.Rows[0].Length, height = map.Rows.Length;
        PreviewDimensions.Text = $"Поле  {width} × {height}";
        PreviewField.Children.Clear();
        PreviewLegend.Children.Clear();
        PreviewField.Rows = height + 1;
        PreviewField.Columns = width + 1;
        double side = 264.0 / Math.Max(width + 1, height + 1);
        PreviewField.Width = side * (width + 1);
        PreviewField.Height = side * (height + 1);

        TextBlock Coordinate(string value)
        {
            var label = Text(value, 14, Dim);
            label.HorizontalAlignment = HorizontalAlignment.Center;
            return label;
        }
        PreviewField.Children.Add(Coordinate(""));
        for (int x = 0; x < width; x++)
            PreviewField.Children.Add(Coordinate(((char)('A'+x)).ToString()));
        for (int y = 0; y < height; y++)
        {
            PreviewField.Children.Add(Coordinate((y+1).ToString()));
            for (int x = 0; x < width; x++)
            {
                char code = map.Rows[y][x];
                var cell = PreviewTile(code);
                var name = $"{(char)('A'+x)}{y+1} · {Legend.First(item => item.Code == code).Label}";
                cell.ToolTip = name;
                AutomationProperties.SetName(cell,name);
                PreviewField.Children.Add(cell);
            }
        }
        foreach (var (code,label) in Legend)
        {
            if (!map.Rows.Any(row => row.Contains(code))) continue;
            var item = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0,6,0,0) };
            var icon = PreviewTile(code);
            icon.Width = icon.Height = 26;
            icon.Margin = new Thickness(0,0,10,0);
            item.Children.Add(icon);
            item.Children.Add(Text(label,17,Ink("#DFECF3")));
            PreviewLegend.Children.Add(item);
        }
    }

    private static readonly Dictionary<char,DrawingImage> TileArt =
        Legend.ToDictionary(item => item.Code, item => DrawTile(item.Code));

    private static Image PreviewTile(char code) =>
        new() { Source = TileArt[code], Margin = new Thickness(.8) };

    private static DrawingImage DrawTile(char code)
    {
        var drawing = new DrawingGroup();
        using (var dc = drawing.Open())
        {
            void Shape(string color, string path) => dc.DrawGeometry(Ink(color),null,Geometry.Parse(path));
            string fill = code switch
            {
                '#' => "#101F31", 'S' => "#12635F", 'E' => "#725332", '^' => "#503741", _ => "#30516A"
            };
            dc.DrawRoundedRectangle(Ink(fill), null, new Rect(0,0,24,24),2,2);
            switch (code)
            {
                case '#':
                    Shape("#53687A","M3,20 L3,5 6,3 19,3 21,5 21,20 Z");
                    Shape("#22364C","M3,20 L6,15 18,15 21,20 Z M6,15 L3,10 8,6 17,6 21,10 18,15 Z");
                    Shape("#384E65","M3,6 H11 V10 H3 Z M13,6 H21 V10 H13 Z M7,12 H17 V17 H7 Z");
                    break;
                case 'S':
                    Shape("#A2FFF1","M6,21 V3 H8 V4 L19,7 8,12 V21 Z");
                    break;
                case 'E':
                    Shape("#FFDA90","M4,21 V10 A8,8 0 0 1 20,10 V21 H17 V10 A5,5 0 0 0 7,10 V21 Z");
                    Shape("#FFEAC0","M9,14 L12,10 15,14 12,18 Z");
                    break;
                case '*':
                    Shape("#9AE2FF","M12,2 L20,10 12,22 4,10 Z");
                    Shape("#4087E1","M4,10 H20 L12,22 Z");
                    Shape("#F5FFFF","M12,2 L10,10 H4 Z");
                    Shape("#88CAFF","M10,10 H15 L12,22 Z");
                    break;
                case '^':
                    Shape("#FFA38B","M12,3 L22,20 H2 Z");
                    Shape("#692B2A","M11,9 H13 V15 H11 Z M11,16 H13 V18 H11 Z");
                    break;
                default:
                    dc.DrawEllipse(Ink("#6592A9"),null,new Point(12,12),1.25,1.25);
                    break;
            }
        }
        var image = new DrawingImage(drawing);
        image.Freeze();
        return image;
    }
}
