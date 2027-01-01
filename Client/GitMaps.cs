using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;

namespace Asterwyld;

public partial class MainWindow
{
    private void GitMaps()
    {
        Begin("Карты на GitHub");
        const string searchHelp = "Найдите карту по названию или ID и выберите версию.";
        var help = Text(searchHelp,16,Dim);
        Add(help, 8);
        var filters = new StackPanel();
        var field = new Grid();
        var query = new TextBox { MaxLength = 100, Padding = new Thickness(14,9,47,9) };
        AutomationProperties.SetName(query, "Поиск по названию или ID карты");
        field.Children.Add(query);
        var hint = Text("Поиск карт…", 18, Dim);
        hint.IsHitTestVisible = false;
        hint.Margin = new Thickness(16,0,0,0);
        field.Children.Add(hint);
        var clear = ButtonFor("×", () => { query.Clear(); query.Focus(); });
        clear.HorizontalAlignment = HorizontalAlignment.Right;
        clear.ToolTip = "Очистить поиск";
        clear.Padding = new Thickness(0);
        clear.Margin = new Thickness(5);
        clear.Width = clear.MinHeight = 32;
        clear.Visibility = Visibility.Collapsed;
        field.Children.Add(clear);
        filters.Children.Add(field);
        var meta = new Grid { Margin = new Thickness(0,12,0,0) };
        var compatible = new CheckBox { Content = "Только доступные для загрузки",
            Foreground = Dim, FontSize = 15, VerticalContentAlignment = VerticalAlignment.Center };
        var count = Text("",15,Frost);
        count.HorizontalAlignment = HorizontalAlignment.Right;
        meta.Children.Add(compatible);
        meta.Children.Add(count);
        filters.Children.Add(meta);
        Add(filters, 16);
        var list = new StackPanel();
        var pane = new ScrollViewer { Content = list, Height = 290, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        Add(pane, 12);
        Add(ButtonFor("К библиотеке", ShowLibrary), 16);

        string? commit = null;
        MapProject[] maps = [];
        MapProject[] results = [];
        CancellationTokenSource? active = null;
        pane.Unloaded += (_,_) => active?.Cancel();
        async Task Run(Func<CancellationToken,Task> job)
        {
            if (active != null) return;
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
            active = timeout;
            try
            {
                list.IsEnabled = false;
                filters.IsEnabled = commit == null;
                Notice.Text = "Загружаем данные с GitHub…";
                await job(timeout.Token);
                if (Body.Children.Contains(pane)) Notice.Text = "";
            }
            catch (Exception ex) when (ex is HttpRequestException or IOException or InvalidDataException or
                UnauthorizedAccessException or JsonException or OperationCanceledException or RuleError)
            {
                if (!Body.Children.Contains(pane)) return;
                Notice.Text = ex is RuleError ? ex.Message :
                    "Загрузка не удалась. Проверьте подключение к GitHub и повторите попытку.";
                if (commit == null)
                {
                    list.Children.Clear();
                    list.Children.Add(ButtonFor("Повторить загрузку", LoadCatalog));
                }
            }
            finally { active = null; list.IsEnabled = filters.IsEnabled = true; }
        }

        void Download(string commit, MapProject map, MapRelease release)
        {
            if (MessageBox.Show(this, $"Скачать «{map.Title}» v{release.Version} из GitHub ({release.Bytes} байт)?\n\n" +
                "Другие версии останутся в библиотеке.", "Загрузка карты", MessageBoxButton.YesNo,
                MessageBoxImage.Question, MessageBoxResult.No) != MessageBoxResult.Yes) return;
            _ = Run(async token =>
            {
                var level = await MapReleases.Download(commit, map, release, token);
                token.ThrowIfCancellationRequested();
                if (!Body.Children.Contains(pane)) return;
                ChooseEntry(library.Import(level));
                Notice.Text = $"Выбрана версия v{release.Version}.";
            });
        }

        void Browse()
        {
            if (commit == null) return;
            help.Text = searchHelp;
            filters.Visibility = Visibility.Visible;
            list.Children.Clear();
            Notice.Text = "";
            results = MapReleases.Search(maps, query.Text, compatible.IsChecked == true);
            count.Text = $"Найдено {results.Length} из {maps.Length}";
            foreach (var map in results)
            {
                var row = new DockPanel();
                var arrow = Text("→", 22, Frost);
                DockPanel.SetDock(arrow, Dock.Right);
                row.Children.Add(arrow);
                var details = new StackPanel();
                details.Children.Add(Text(map.Title,20,Gold,true));
                details.Children.Add(Text(map.Id + (map.CanDownload ? "   ·   Можно скачать" : map.Id == "StarfallBastion" ? "   ·   Встроенная карта" : "   ·   Только история версий"),
                    15, map.CanDownload ? Frost : Dim));
                row.Children.Add(details);
                var button = ButtonFor(row, () => OpenVersions(map));
                button.HorizontalContentAlignment = HorizontalAlignment.Stretch;
                AutomationProperties.SetName(button, $"Версии карты {map.Title}");
                list.Children.Add(button);
            }
            if (results.Length == 0)
                list.Children.Add(Text("Карт не найдено. Измените запрос или снимите фильтр.", 17, Dim));
            pane.ScrollToTop();
        }

        void OpenVersions(MapProject map) => _ = Run(async token =>
        {
            if (commit == null) return;
            var history = await MapReleases.Find(commit, map, token);
            token.ThrowIfCancellationRequested();
            if (!Body.Children.Contains(pane)) return;
            filters.Visibility = Visibility.Collapsed;
            help.Text = map.CanDownload ? "Выберите версию для загрузки в библиотеку." : "История версий";
            list.Children.Clear();
            list.Children.Add(ButtonFor("←   К результатам поиска", () => { Browse(); query.Focus(); }));
            var title = Text(map.Title, 22, Gold, true);
            title.Margin = new Thickness(0,18,0,6);
            list.Children.Add(title);
            foreach (var release in history)
            {
                if (map.CanDownload)
                    list.Children.Add(ButtonFor($"Скачать v{release.Version}    ·    {release.Bytes} байт    ↓",
                        () => Download(commit, map, release)));
                else if (map.Id == "StarfallBastion" && Bastion.History.Any(local =>
                    local.Version == release.Version && local.Bytes == release.Bytes &&
                    local.Sha256.Equals(release.Sha256, StringComparison.OrdinalIgnoreCase)))
                    list.Children.Add(BastionEntry(release.Version));
                else
                    list.Children.Add(Text($"v{release.Version}    ·    Нужна сборка с поддержкой этой карты в реальном времени.",16,Dim));
            }
            pane.ScrollToTop();
        });
        query.TextChanged += (_,_) =>
        {
            hint.Visibility = query.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
            clear.Visibility = query.Text.Length == 0 ? Visibility.Collapsed : Visibility.Visible;
            Browse();
        };
        query.KeyDown += (_,e) =>
        {
            if (e.Key != Key.Enter || results.Length != 1 || active != null) return;
            e.Handled = true;
            PlayClick();
            OpenVersions(results[0]);
        };
        compatible.Click += (_,_) => { PlayClick(); Browse(); };
        query.Loaded += (_,_) => query.Focus();
        void LoadCatalog() => _ = Run(async token =>
        {
            var result = await MapReleases.Open(token);
            token.ThrowIfCancellationRequested();
            if (!Body.Children.Contains(pane)) return;
            (commit, maps) = result;
            Browse();
        });
        LoadCatalog();
    }
}
