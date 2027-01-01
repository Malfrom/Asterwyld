using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;

namespace Asterwyld;

public partial class MainWindow
{
    private readonly CancellationTokenSource mapLifetime = new();
    private readonly Dictionary<string,MapUpdate> mapUpdates = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string,(MapGroup Group, Button Button)> updateRows = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string,CancellationTokenSource> downloads = new(StringComparer.OrdinalIgnoreCase);

    private static bool MapError(Exception ex) => ex is HttpRequestException or IOException or InvalidDataException
        or UnauthorizedAccessException or JsonException or OperationCanceledException or RuleError;

    private async Task CheckInstalledMaps()
    {
        var groups = updateRows.Values.Select(r => r.Group).ToArray();
        if (groups.Length == 0) return;
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(mapLifetime.Token);
        timeout.CancelAfter(TimeSpan.FromSeconds(45));
        var token = timeout.Token;
        try
        {
            var (commit, catalog) = await MapReleases.Open(token);
            using var slots = new SemaphoreSlim(4);
            await Task.WhenAll(groups.Select(async group =>
            {
                var project = MapUpdate.ProjectFor(group,catalog);
                if (project == null) return;
                await slots.WaitAsync(token);
                try
                {
                    var update = await MapReleases.CheckUpdate(commit,project,group,token);
                    if (update == null || token.IsCancellationRequested) return;
                    mapUpdates[group.Title] = update;
                    RefreshUpdate(group.Title);
                }
                catch (Exception ex) when (MapError(ex)) { /* One unavailable map must not hide other updates. */ }
                finally { slots.Release(); }
            }));
        }
        catch (Exception ex) when (MapError(ex)) { /* The local library works offline. */ }
    }

    private Button UpdateButton(MapGroup group)
    {
        var button = ButtonFor("Обновить", () => _ = UpdateMap(group.Title));
        button.Visibility = Visibility.Collapsed;
        button.Margin = new Thickness(10,0,0,0);
        button.Padding = new Thickness(18,0,18,0);
        button.MinHeight = button.Height = 32;
        button.FontSize = 16;
        button.Foreground = Gold;
        button.BorderBrush = Ink("#BD9B62");
        button.Background = Ink("#362C20");
        DockPanel.SetDock(button,Dock.Right);
        updateRows[group.Title] = (group,button);
        RefreshUpdate(group.Title);
        return button;
    }

    private void RefreshUpdate(string title)
    {
        if (!updateRows.TryGetValue(title,out var row)) return;
        var button = row.Button;
        if (!mapUpdates.TryGetValue(title,out var update) || !update.AppliesTo(row.Group))
        {
            button.Visibility = Visibility.Collapsed;
            return;
        }
        var busy = downloads.ContainsKey(title);
        button.Content = busy ? "Отменить" : "Обновить";
        button.ToolTip = busy ? "Отменить загрузку" :
            $"Скачать v{update.Release.Version} из GitHub ({PackageSize(update.Release)}). Прежние версии сохранятся.";
        AutomationProperties.SetName(button, $"{button.Content} · {title} · v{update.Release.Version}");
        button.Visibility = Visibility.Visible;
    }

    private async Task UpdateMap(string title)
    {
        if (downloads.TryGetValue(title,out var pending)) { pending.Cancel(); return; }
        if (!updateRows.TryGetValue(title,out var row) || !mapUpdates.TryGetValue(title,out var update) ||
            !update.AppliesTo(row.Group)) return;
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(mapLifetime.Token);
        timeout.CancelAfter(TimeSpan.FromSeconds(90));
        downloads[title] = timeout;
        RefreshUpdate(title);
        Notice.Text = $"Загружаем «{title}» v{update.Release.Version}…";
        try
        {
            var level = await MapReleases.Download(update.Commit,update.Project,update.Release,timeout.Token);
            timeout.Token.ThrowIfCancellationRequested();
            var installed = library.Import(level);
            chosenRevisions.Remove(title);
            // A completed background download must not navigate away from a lobby or a different page.
            if (!entering && battle == null && updateRows.ContainsKey(title))
            {
                if (selectedBattle == null && ReferenceEquals(row.Button,updateRows[title].Button)) ShowHome(installed);
                else Home();
                if (Notice.Text.Length == 0)
                    Notice.Text = $"Установлена v{update.Release.Version}. Прежние версии сохранены.";
            }
        }
        catch (Exception ex) when (MapError(ex))
        {
            if (!entering && updateRows.ContainsKey(title))
                Notice.Text = ex is OperationCanceledException ? "Загрузка прервана. Можно повторить обновление." :
                    "Не удалось обновить карту. Проверьте сеть и повторите попытку.";
        }
        finally
        {
            downloads.Remove(title);
            RefreshUpdate(title);
        }
    }
}
