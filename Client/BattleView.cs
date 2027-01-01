using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;

namespace Asterwyld;

internal sealed class BattleView : WebView2
{
    private const string Origin = "https://game.asterwyld.invalid/";
    private const string Page = Origin + "index.html";
    private readonly TaskCompletionSource ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private bool closed;
    private bool initialized;
    private readonly HashSet<Guid> reported = [];
    private Guid[] departed = [];
    internal int MatchRevision { get; init; }
    internal event Action? ExitRequested;
    internal event Action<Guid>? DismissRequested;
    internal event Action? ToggleRequested;
    internal event Action<string>? Outbound;
    internal event Action? Failed;

    internal async Task Start(Member[] members, Guid me, bool solo, double volume, double musicVolume = .66)
    {
        var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Asterwyld", "WebView2");
        var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: path);
        if (closed) return;
        await EnsureCoreWebView2Async(environment);
        if (closed) return;
        var core = CoreWebView2;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.NavigationStarting += (_,e) => e.Cancel = e.Uri != Page;
        core.NewWindowRequested += (_,e) => e.Handled = true;
        core.PermissionRequested += (_,e) => e.State = CoreWebView2PermissionState.Deny;
        core.DownloadStarting += (_,e) => e.Cancel = true;
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (_,e) =>
        {
            string url = e.Request.Uri;
            var file = url.StartsWith(Origin, StringComparison.Ordinal) ? url[Origin.Length..] : "";
            string? type = file switch
            {
                "index.html" => "text/html; charset=utf-8",
                "style.css" or "siege.css" => "text/css",
                "star.svg" => "image/svg+xml",
                "main.js" or "ui.js" or "render.js" or "engine.mjs" or "battle.js" or "sound.mjs" or "cues.mjs" => "text/javascript",
                "draft.mjs" or "draft-ui.mjs" or "encounters.mjs" or "navigation.mjs" or "vision.mjs" or "regions.mjs" or "rescue.mjs" or
                "orders.mjs" or "commander.mjs" or "placements.mjs" or "combat.mjs" or
                "fortifications.mjs" or "rewards.mjs" or
                "targeting.mjs" or "projectiles.mjs" or
                "siege-ui.mjs" or "campaign.mjs" or "champions.mjs" or "goods.mjs" or "siege-wire.mjs" or "tactics.mjs" or
                "siege-view.mjs" or "director.mjs" or "abilities.mjs" or "forge.mjs" or "siege.mjs" or "portraits.mjs" => "text/javascript",
                "music.mp3" => "audio/mpeg",
                "effects.wav" => "audio/wav",
                "scenario.json" or "roster.json" or "goods.json" or "campaign.json" => "application/json",
                "arena.png" or "heroes.png" => "image/png",
                _ => null
            };
            var stream = type == null || e.Request.Method != "GET" ? null : Bastion.Open(file);
            e.Response = stream == null
                ? environment.CreateWebResourceResponse(null, 404, "Not Found", "")
                : environment.CreateWebResourceResponse(stream, 200, "OK",
                    $"Content-Type: {type}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n" +
                    "Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'; base-uri 'none'");
        };
        core.WebMessageReceived += Message;
        core.ProcessFailed += (_,_) => { if (!closed) Failed?.Invoke(); };
        core.NavigationCompleted += (_,e) =>
        {
            if (!e.IsSuccess) ready.TrySetException(new InvalidDataException("Игра не загрузилась."));
        };
        core.Navigate(Page);
        await ready.Task;
        if (closed) return;
        core.PostWebMessageAsJson(JsonSerializer.Serialize(new
        {
            type = "init", id = me, host = members[0].Id, solo, volume, musicVolume,
            players = members.Select(p => new { id = p.Id, name = p.Name, kind = p.Hero })
        }));
        initialized = true;
        ReportDepartures();
        Focus();
    }

    // The host can receive one or more roster changes while WebView2 starts.
    // Retain the complete difference until init has been posted on this view.
    internal void SyncDepartures(BattleLineup lineup, Member[] active)
    {
        if (closed || lineup.Revision != MatchRevision) return;
        departed = [.. lineup.Departed(active)];
        ReportDepartures();
    }

    private void ReportDepartures()
    {
        if (closed || !initialized) return;
        foreach (var id in departed)
        {
            if (reported.Contains(id)) continue;
            try
            {
                CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "departed", id }));
                reported.Add(id);
            }
            catch (Exception e) when (e is COMException or InvalidOperationException)
            {
                Failed?.Invoke();
                return;
            }
        }
    }

    private void Message(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (closed || e.Source != Page) return;
        using var doc = JsonDocument.Parse(e.WebMessageAsJson);
        var msg = doc.RootElement;
        if (msg.ValueKind != JsonValueKind.Object || !msg.TryGetProperty("type", out var type) ||
            type.ValueKind != JsonValueKind.String) return;
        switch (type.GetString())
        {
            case "ready": ready.TrySetResult(); break;
            case "exit": ExitRequested?.Invoke(); break;
            case "fullscreen": ToggleRequested?.Invoke(); break;
            case "dismiss" when initialized && MatchRevision > 0 &&
                msg.TryGetProperty("id", out var target) && target.ValueKind == JsonValueKind.String &&
                target.TryGetGuid(out var id) && id != Guid.Empty:
                DismissRequested?.Invoke(id);
                break;
            case "battle" when msg.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Object:
                Outbound?.Invoke(data.GetRawText());
                break;
        }
    }

    internal void MenuKey()
    {
        if (!closed && ready.Task.IsCompletedSuccessfully)
            CoreWebView2.PostWebMessageAsJson("""{"type":"menu"}""");
    }

    internal void Deliver(Guid sender, string payload)
    {
        if (closed || !ready.Task.IsCompletedSuccessfully) return;
        // Parse and serialize the payload as data. No peer can submit JavaScript or native UI commands.
        try
        {
            using var doc = JsonDocument.Parse(payload);
            CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "battle", id = sender, data = doc.RootElement }));
        }
        catch (JsonException) { }
        catch (Exception e) when (e is COMException or InvalidOperationException) { Failed?.Invoke(); }
    }

    internal void ShutdownBattle()
    {
        closed = true;
        ready.TrySetCanceled();
        Dispose();
    }
}

public partial class MainWindow
{
    private BattleView? battle;
    private void ReceiveBattle(Guid sender, string data)
    {
        if (state is { Game: "bastion", Phase: "play" } match && match.Members.Any(m => m.Id == sender))
            battle?.Deliver(sender, data);
    }

    private async void OpenBattle(Member[] members, Guid player, bool solo, int matchRevision = 0)
    {
        if (battle != null || closing) return;
        SoundPanel.Visibility = Visibility.Collapsed;
        Shell.Visibility = Visibility.Collapsed;
        BattleLayer.Visibility = Visibility.Visible;
        var message = Text("Загружаем поле боя…", 24, Gold, true);
        message.HorizontalAlignment = HorizontalAlignment.Center;
        BattleLayer.Children.Add(message);
        var view = battle = new BattleView { MatchRevision = matchRevision };
        BattleLayer.Children.Add(view);
        void Fail(string hint)
        {
            if (battle != view) return;
            CloseBattle();
            if (solo) BastionPage();
            else
            {
                Begin("Бой остановлен");
                if (Hosting) Add(ButtonFor("Вернуться в лобби", () => Act("back"), true), 18);
                Add(ButtonFor("Выйти из комнаты", () => _ = Leave()));
            }
            Notice.Text = hint;
        }
        view.ExitRequested += () => Dispatcher.InvokeAsync(() =>
        {
            if (view != battle) return;
            if (solo) { CloseBattle(); BastionPage(); }
            else if (Hosting) Act("back");
            else _ = Leave();
        });
        view.Failed += () => Dispatcher.InvokeAsync(() => Fail("Игровое окно закрылось. Повторите запуск карты."));
        view.DismissRequested += id => Dispatcher.InvokeAsync(() =>
        {
            if (view != battle || solo || Bastion.Version != Bastion.NetworkVersion || online?.Hosting != true ||
                state is not { Game: "bastion", Phase: "play", Lineup: { } lineup } current ||
                lineup.Revision != view.MatchRevision || current.Members[0].Id != me ||
                !current.Members.Skip(1).Any(m => m.Id == id)) return;
            Act("dismiss", target: id);
        });
        view.ToggleRequested += ToggleScreen;
        view.Outbound += data =>
        {
            if (view != battle || solo || online == null) return;
            try { online.SendBattle(data); }
            catch (Exception e) when (e is RuleError or InvalidDataException or ObjectDisposedException)
            {
                // Poll keeps checking membership. A transient failure must not stop the next snapshot.
            }
        };
        try
        {
            audio?.Volume(new AudioSettings(0, Levels.Effects));
            await view.Start(members, player, solo, Levels.Effects / 100d, Levels.Music / 100d).WaitAsync(TimeSpan.FromSeconds(35));
        }
        catch (WebView2RuntimeNotFoundException)
        { Fail("Для боя нужен Microsoft Edge WebView2 Runtime. Установите его с сайта Microsoft и повторите запуск."); }
        catch (Exception)
        { Fail("Не удалось загрузить карту. Проверьте установку WebView2 и перезапустите Asterwyld."); }
    }

    private void CloseBattle()
    {
        var view = battle;
        if (view == null) return;
        battle = null;
        BattleLayer.Children.Clear();
        BattleLayer.Visibility = Visibility.Collapsed;
        Shell.Visibility = Visibility.Visible;
        view.ShutdownBattle();
        audio?.Volume(Levels);
    }
}
