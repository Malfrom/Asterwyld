using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;

namespace Asterwyld;

public partial class MainWindow
{
    private void GitMaps()
    {
        Begin("Версии с GitHub");
        Add(Text("Выберите карту, затем нужную версию. Установленные карты доступны без сети.",16, Dim), 12);
        var list = new StackPanel();
        var pane = new ScrollViewer { Content = list, MaxHeight = 340, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        Add(pane, 12);
        Add(ButtonFor("К библиотеке", ShowLibrary), 16);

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
                Notice.Text = "Загружаем данные с GitHub…";
                await job(timeout.Token);
                if (Body.Children.Contains(pane)) Notice.Text = "";
            }
            catch (Exception ex) when (ex is HttpRequestException or IOException or InvalidDataException or
                UnauthorizedAccessException or JsonException or OperationCanceledException or RuleError)
            {
                if (Body.Children.Contains(pane)) Notice.Text = ex is RuleError ? ex.Message :
                    "Загрузка не удалась. Проверьте подключение к GitHub и повторите попытку.";
            }
            finally { active = null; list.IsEnabled = true; }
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

        void Browse(string commit, MapProject[] maps)
        {
            list.Children.Clear();
            foreach (var map in maps)
                list.Children.Add(ButtonFor(Text(map.Title + "    →", 18), () => _ = Run(async token =>
                {
                    var history = await MapReleases.Find(commit, map, token);
                    token.ThrowIfCancellationRequested();
                    if (!Body.Children.Contains(pane)) return;
                    list.Children.Clear();
                    list.Children.Add(ButtonFor("←   Все карты", () => Browse(commit, maps)));
                    list.Children.Add(Text(map.Title, 20, Gold, true));
                    foreach (var release in history)
                    {
                        if (map.Kind == "adventure")
                            list.Children.Add(ButtonFor($"v{release.Version}    ·    {release.Bytes} байт    ↓",
                                () => Download(commit, map, release)));
                        else
                            list.Children.Add(Text($"v{release.Version}    ·    Нужна сборка с поддержкой этой карты в реальном времени.",16,Dim));
                    }
                    pane.ScrollToTop();
                })));
            pane.ScrollToTop();
        }

        _ = Run(async token =>
        {
            var result = await MapReleases.Open(token);
            token.ThrowIfCancellationRequested();
            if (Body.Children.Contains(pane)) Browse(result.Commit, result.Maps);
        });
    }
}
