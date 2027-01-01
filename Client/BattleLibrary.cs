using System.IO;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using Microsoft.VisualBasic.FileIO;
using Microsoft.Win32;

namespace Asterwyld;

public partial class MainWindow
{
    private MapRelease? selectedBattle;
    private string? chosenBattleVersion;

    private static Button LibraryTool(string icon, string label, Action click, Brush color, string description)
    {
        var b = ButtonFor(icon,click);
        b.FontFamily = new FontFamily("Segoe MDL2 Assets");
        b.Foreground = color;
        b.Width = 56;
        b.FontSize = 20;
        b.Padding = new Thickness(0);
        b.Margin = new Thickness(10,7,0,0);
        b.ToolTip = label;
        AutomationProperties.SetName(b,label + " · " + description);
        DockPanel.SetDock(b,Dock.Right);
        return b;
    }

    private async Task InstallBattle(string commit, MapRelease release, CancellationToken token)
    {
        var pinned = Bastion.Supported(release) ?? throw new RuleError("Обновите Asterwyld для этой версии карты.");
        var data = await MapReleases.DownloadBattle(commit,Bastion.Project,pinned,token);
        token.ThrowIfCancellationRequested();
        library.InstallBattle(pinned,data);
    }

    private async Task FetchBattle(MapRelease release, CancellationToken token)
    {
        var (commit,projects) = await MapReleases.Open(token);
        var project = projects.SingleOrDefault(p => p.IsBastion) ?? throw new RuleError("Карта недоступна.");
        var history = await MapReleases.Find(commit,project,token);
        if (!history.Any(r => Bastion.Supported(r) == release))
            throw new RuleError("Не найдена совместимая версия карты в каталоге.");
        await InstallBattle(commit,release,token);
    }

    private async Task PrepareNetworkBattle()
    {
        var release = Bastion.Network;
        if (!library.HasBattle(release))
        {
            if (MessageBox.Show(this,$"Для входа нужна карта «{Bastion.Project.Title}» v{release.Version} " +
                $"({PackageSize(release)}). Скачать её из GitHub в «Мои карты»?\n\nПродолжайте, только если доверяете ведущему.",
                "Загрузка карты",MessageBoxButton.YesNo,MessageBoxImage.Question,MessageBoxResult.No) != MessageBoxResult.Yes)
                throw new RuleError("Вход отменён. Карта не загружена.");
            Notice.Text = "Загружаем «Бастион Зорепада»…";
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(mapLifetime.Token);
            timeout.CancelAfter(TimeSpan.FromSeconds(90));
            try { await FetchBattle(release,timeout.Token); }
            catch (Exception ex) when (MapError(ex))
            { throw new RuleError("Не удалось получить карту. Установите её через «Найти карту» и повторите вход."); }
        }
        Bastion.Select(library,release);
    }

    private void SelectInstalledBattle(MapRelease release)
    {
        var latest = Bastion.History.First(library.HasBattle);
        ChooseBattle(latest);
        Notice.Text = $"Установлена v{release.Version}. Выбрана v{latest.Version}.";
    }

    private void ChooseBattle(MapRelease release)
    {
        selectedBattle = release;
        chosenBattleVersion = release.Version;
        Home();
    }

    private void ShowInstalledBattle(MapRelease release)
    {
        ShowSummary(Bastion.Project.Title,release.Version,release.Brief!,false);
        ArenaPanel.Visibility = ArenaButton.Visibility = Visibility.Visible;
        ArenaStatus.Visibility = Visibility.Collapsed;
        ArenaPicture.Source = Bastion.Arena;
    }

    private FrameworkElement BattleRow(MapRelease[] installed, MapRelease release)
    {
        string title = Bastion.Project.Title;
        string label = $"{title} · v{release.Version}";
        bool selected = selectedBattle != null;
        var row = new DockPanel { Margin = new Thickness(0,0,3,0) };
        row.Children.Add(LibraryTool("\uE74D","Удалить карту",() => RemoveBattle(release),Ink("#FFC0B4"),label));
        row.Children.Add(LibraryTool("\uE74E","Сохранить копию в файл",() => ExportBattle(release),Dim,label));
        var line = new DockPanel();
        var art = new Image { Source = Bastion.Arena, Stretch = Stretch.UniformToFill };
        line.Children.Add(new Border { Width = 70, Height = 68, Margin = new Thickness(0,0,16,0),
            ClipToBounds = true, Child = art });
        var details = new StackPanel { Margin = new Thickness(0,0,0,37) };
        details.Children.Add(Text(title + (selected ? "   ✓" : ""),21,selected ? Gold : Brushes.WhiteSmoke,true));
        details.Children.Add(Text(release.Version == Bastion.NetworkVersion ?
            "Оборона  ·  1–8 игроков  ·  По коду или одному" : "Оборона  ·  Одиночная игра",16,Dim));
        line.Children.Add(details);
        var play = ButtonFor(line,() => ChooseBattle(release));
        play.Padding = new Thickness(14,4,14,4);
        play.HorizontalContentAlignment = HorizontalAlignment.Stretch;
        AutomationProperties.SetName(play,"Выбрать карту " + label);
        if (selected) { play.BorderBrush = Frost; play.Background = Ink("#E3133949"); }
        var card = new Grid();
        card.Children.Add(play);
        var versions = new DockPanel { VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(100,0,14,6) };
        if (Versions.Stable(installed[0].Version) < Versions.Stable(Bastion.NetworkVersion))
        {
            var update = ButtonFor("Обновить",() => _ = UpdateBattle());
            update.MinHeight = update.Height = 32;
            update.Padding = new Thickness(10,0,10,0);
            update.Margin = new Thickness(10,0,0,0);
            update.FontSize = 16;
            update.Foreground = Gold;
            update.ToolTip = $"Скачать v{Bastion.NetworkVersion} и сохранить прежние версии";
            DockPanel.SetDock(update,Dock.Right);
            versions.Children.Add(update);
        }
        var picker = new ComboBox { Style = (Style)FindResource("MapRevision"), Height = 32,
            ItemsSource = installed.Select(r => $"v{r.Version}    ·    {PackageSize(r)}").ToArray(),
            SelectedIndex = Array.IndexOf(installed,release) };
        picker.Resources[typeof(ScrollBar)] = FindResource("MapScrollBar");
        AutomationProperties.SetName(picker,"Версия карты " + title);
        void Select()
        {
            if (picker.SelectedIndex < 0 || installed[picker.SelectedIndex] == release) return;
            PlayClick();
            ChooseBattle(installed[picker.SelectedIndex]);
        }
        picker.DropDownOpened += (_,_) => PlayClick();
        picker.DropDownClosed += (_,_) => Select();
        picker.SelectionChanged += (_,_) => { if (!picker.IsDropDownOpen) Select(); };
        versions.Children.Add(picker);
        card.Children.Add(versions);
        row.Children.Add(card);
        return row;
    }

    private async Task UpdateBattle()
    {
        if (entering) return;
        entering = true;
        Body.IsEnabled = false;
        Notice.Text = $"Загружаем «{Bastion.Project.Title}» v{Bastion.NetworkVersion}…";
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(mapLifetime.Token);
        timeout.CancelAfter(TimeSpan.FromSeconds(90));
        try
        {
            await FetchBattle(Bastion.Network,timeout.Token);
            SelectInstalledBattle(Bastion.Network);
        }
        catch (Exception e) when (MapError(e)) { Notice.Text = "Не удалось обновить карту. Проверьте подключение к GitHub."; }
        finally { entering = false; Body.IsEnabled = true; }
    }

    private void ExportBattle(MapRelease release)
    {
        var dialog = new SaveFileDialog { Filter = "Архив карты (*.zip)|*.zip", DefaultExt = ".zip",
            FileName = $"StarfallBastion-{release.Version}.zip", OverwritePrompt = true };
        if (dialog.ShowDialog(this) != true) return;
        try
        {
            if (Path.GetFullPath(dialog.FileName).StartsWith(mapRoot + Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)
                || !dialog.FileName.EndsWith(".zip",StringComparison.OrdinalIgnoreCase))
                throw new RuleError("Выберите ZIP-файл за пределами библиотеки.");
            File.WriteAllBytes(dialog.FileName,library.ReadBattle(release));
            Notice.Text = "Копия карты сохранена.";
        }
        catch (Exception e) when (MapError(e)) { Notice.Text = e is RuleError ? e.Message : "Не удалось сохранить копию карты."; }
    }

    private void RemoveBattle(MapRelease release)
    {
        if (MessageBox.Show(this,$"Переместить «{Bastion.Project.Title}» v{release.Version} вместе с музыкой и графикой в корзину?\n" +
            "Другие версии останутся в библиотеке.","Удалить карту",MessageBoxButton.YesNo,MessageBoxImage.Warning,
            MessageBoxResult.No) != MessageBoxResult.Yes) return;
        try
        {
            library.DeleteBattle(release,path => FileSystem.DeleteFile(path,UIOption.OnlyErrorDialogs,
                RecycleOption.SendToRecycleBin,UICancelOption.ThrowException));
            chosenBattleVersion = null;
            Home();
            Notice.Text = "Архив карты перемещён в корзину.";
        }
        catch (Exception e) when (MapError(e) || e is System.ComponentModel.Win32Exception)
        { Notice.Text = "Не удалось удалить карту. Проверьте доступ к файлу."; }
    }
}
