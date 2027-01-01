using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;

namespace Asterwyld;

public partial class MainWindow
{
    private static string PackageSize(MapRelease release)
    {
        int size = release.Bytes + (release.Track?.Bytes ?? 0);
        string prefix = release.Track == null ? "" : "с музыкой · ";
        return prefix + (size < 1024 ? $"{size} байт" : size < 1048576 ? $"{size / 1024.0:F1} КиБ" :
            $"{size / 1048576.0:F2} МиБ");
    }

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
        Add(ButtonFor("Назад", Home), 16);

        string? commit = null;
        MapProject[] maps = [];
        MapProject[] results = [];
        CancellationTokenSource? active = null;
        pane.Unloaded += (_,_) => active?.Cancel();
        async Task Run(Func<CancellationToken,Task> job)
        {
            if (active != null) return;
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(90));
            active = timeout;
            try
            {
                list.IsEnabled = false;
                filters.IsEnabled = commit == null;
                Notice.Text = "Загружаем данные с GitHub…";
                await job(timeout.Token);
                if (Body.Children.Contains(pane)) Notice.Text = "";
            }
            catch (Exception ex) when (MapError(ex))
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
            if (MessageBox.Show(this, $"Скачать «{map.Title}» v{release.Version} из GitHub ({PackageSize(release)})?\n\n" +
                "Другие версии останутся в библиотеке.", "Загрузка карты", MessageBoxButton.YesNo,
                MessageBoxImage.Question, MessageBoxResult.No) != MessageBoxResult.Yes) return;
            _ = Run(async token =>
            {
                if (map.IsBastion)
                {
                    await InstallBattle(commit,release,token);
                    if (Body.Children.Contains(pane)) SelectInstalledBattle(release);
                    return;
                }
                var level = await MapReleases.Download(commit, map, release, token);
                token.ThrowIfCancellationRequested();
                if (!Body.Children.Contains(pane)) return;
                SelectInstalled(library.Import(level));
            });
        }

        void Browse()
        {
            if (commit == null) return;
            HidePreview();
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
                details.Children.Add(Text(map.Id + (map.CanDownload ? "   ·   Можно скачать" : "   ·   Нужна другая сборка"),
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
            help.Text = "Выберите версию, чтобы посмотреть описание, цель и правила.";
            list.Children.Clear();
            list.Children.Add(ButtonFor("←   К результатам поиска", () => { Browse(); query.Focus(); }));
            var header = new DockPanel { Margin = new Thickness(0,20,0,12) };
            var actions = new StackPanel { Margin = new Thickness(10,0,0,0), VerticalAlignment = VerticalAlignment.Center };
            DockPanel.SetDock(actions, Dock.Right);
            header.Children.Add(actions);
            header.Children.Add(Text(map.Title, 24, Gold, true));
            list.Children.Add(header);
            var picker = new ComboBox
            {
                Style = (Style)FindResource("MapRevision"), Height = 40,
                ItemsSource = history.Select(r => $"v{r.Version}    ·    {PackageSize(r)}").ToArray(),
                SelectedIndex = 0
            };
            AutomationProperties.SetName(picker, "Версия карты " + map.Title);
            picker.Resources[typeof(System.Windows.Controls.Primitives.ScrollBar)] = FindResource("MapScrollBar");
            list.Children.Add(picker);
            var footer = new StackPanel { Margin = new Thickness(0,8,0,0) };
            list.Children.Add(footer);
            void SelectRelease()
            {
                HidePreview();
                actions.Children.Clear();
                footer.Children.Clear();
                if (picker.SelectedIndex < 0) return;
                var release = history[picker.SelectedIndex];
                if (release.Preview is { } preview)
                    actions.Children.Add(PreviewButton(() => ShowPreview(preview.ToMap(map,release.Version))));
                else if (release.Brief is { } brief)
                    actions.Children.Add(PreviewButton(() => {
                        ShowSummary(map.Title,release.Version,brief,false);
                        if (release.Image != null) _ = ShowArena(commit,map,release);
                    }));
                else
                    actions.Children.Add(Text("Нет превью",16,Dim));
                if (map.IsBastion && Bastion.Supported(release) == null)
                    footer.Children.Add(Text("Для этой версии обновите Asterwyld.",16,Dim));
                else if (map.IsBastion && library.HasBattle(release))
                    footer.Children.Add(ButtonFor($"Открыть v{release.Version} в «Моих картах»", () => ChooseBattle(release), true));
                else if (map.CanDownload)
                    footer.Children.Add(ButtonFor($"Скачать v{release.Version}   ↓", () => Download(commit,map,release), true));
                else
                    footer.Children.Add(Text("Для игры нужна сборка с поддержкой карт в реальном времени.",16,Dim));
                if (map.IsBastion && Bastion.Supported(release) != null)
                    footer.Children.Add(Text(release.Version == Bastion.NetworkVersion ?
                        "Одиночная игра или комната по коду для 1–8 игроков." : "Архивная версия для одиночной игры.",16,Dim));
            }
            picker.SelectionChanged += (_,_) => { PlayClick(); SelectRelease(); };
            SelectRelease();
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
