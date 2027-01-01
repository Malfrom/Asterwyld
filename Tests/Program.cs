using Asterwyld;
using System.Net;

if (args is ["--eos-smoke"])
{
#if WITH_EOS
    EosSmoke.Run();
    return;
#else
    throw new InvalidOperationException("Для проверки сети нужна сборка с SDK Epic.");
#endif
}

static void Check(bool success, string label)
{
    if (!success) throw new Exception(label);
    Console.WriteLine("OK " + label);
}
static async Task Reject(Func<Task> action, string label, int status = 400)
{
    try { await action(); }
    catch (RuleError error) when (error.Status == status) { Check(true, label); return; }
    throw new Exception(label);
}
Check(Versions.Stable("v0.10.0") > Versions.Stable("v0.9.9") &&
    Versions.Stable("v0.3.0-beta") == null, "stable versions");

AdventureTests.Run();
BattleRoomTests.Run();
RealtimeWireTests.Run();
await DiscoveryTests.Run();
MapLibraryTests.Run();
await MapUpdateTests.Run();
var data = Directory.CreateTempSubdirectory("AsterwyldAudio-");
try
{
    var file = Path.Combine(data.FullName, "volume.txt");
    Check(AudioSettings.Load(file) == new AudioSettings(50, 50), "music and effects default to 50");
    new AudioSettings(0, 78).Save(file);
    Check(AudioSettings.Load(file) == new AudioSettings(0, 78), "mute and separate volume persist");
    new AudioSettings(110, -5).Save(file);
    Check(AudioSettings.Load(file) == new AudioSettings(100, 0), "volume clamped");
    File.WriteAllText(file,"oops");
    Check(AudioSettings.Load(file) == new AudioSettings(50, 50), "damaged preferences use defaults");
}
finally { data.Delete(true); }
await TransferTests.Run();
var clock = new TestClock();
var rooms = new Rooms(clock);
var level = new AdventureMap(1, "Тропа", ["S*E", ".##", "..."], 1, 2, 0);
var solo = rooms.Enter(new("Ведущий", null, "adventure", Catalog.Protocol, level));
var board = rooms.Execute(solo.Token, new("start", solo.Board.Revision))!;
board = rooms.Execute(solo.Token, new("move", board.Revision, 1))!;
board = rooms.Execute(solo.Token, new("move", board.Revision, 2))!;
Check(board.Phase == "end" && board.Message.Contains("Победа"), "solo map completed");
board = rooms.Execute(solo.Token, new("back", board.Revision))!;
var guest = rooms.Enter(new("Друг", board.Code, "", Catalog.Protocol));
var beforeJoin = guest.Board with { Revision = guest.Board.Revision - 1, Members = [guest.Board.Members[0]] };
var readyOnly = guest.Board with { Revision = guest.Board.Revision + 1,
    Members = [guest.Board.Members[0], guest.Board.Members[1] with { Ready = true }] };
Check(LobbyChanges.Compare(beforeJoin, guest.Board, solo.Id) == LobbySound.Arrival, "guest arrival cue");
Check(LobbyChanges.Compare(guest.Board, readyOnly, solo.Id) == LobbySound.None, "ready is silent");
Check(LobbyChanges.Compare(guest.Board, guest.Board, solo.Id) == LobbySound.None, "poll is silent");
Check(LobbyChanges.Compare(guest.Board, beforeJoin with {Revision = readyOnly.Revision}, solo.Id)
    == LobbySound.Departure, "guest departure cue");
Check(LobbyChanges.Compare(guest.Board, readyOnly with { Members = [guest.Board.Members[0],
    guest.Board.Members[1] with { Id = Guid.NewGuid() }] }, solo.Id)
    == (LobbySound.Arrival | LobbySound.Departure), "same count different players");
clock.Advance(46);
rooms.Sweep();
Check(rooms.Execute(solo.Token, new("poll", 0))!.Members.Length == 1, "idle guest expires");
await Reject(() => Task.FromResult(rooms.Execute(guest.Token, new("poll", 0))), "expired token", 401);
guest = rooms.Enter(new("Друг", board.Code, "", Catalog.Protocol));
board = rooms.Execute(guest.Token, new("ready", guest.Board.Revision))!;
board = rooms.Execute(solo.Token, new("start", board.Revision))!;
clock.Advance(45);
Check(rooms.Execute(guest.Token, new("poll", 0))!.Phase == "play", "guest still active at 45 seconds");
clock.Advance(45);
clock.AdvanceMs(1);
await Reject(() => Task.FromResult(rooms.Execute(guest.Token, new("poll", 0))), "expired guest cannot renew without sweep", 401);
board = rooms.Execute(solo.Token, new("poll", 0))!;
Check(board.Phase == "lobby" && board.Members.Length == 1 && board.Message.Contains("прервана"),
    "expiry during play removes guest and cancels game");
await Reject(() => Task.FromResult(rooms.Execute(guest.Token, new("poll", 0))), "expired guest token removed", 401);
for (var i = 0; i < 7; ++i) rooms.Enter(new("Player" + i, board.Code, "", Catalog.Protocol));
await Reject(() => Task.FromResult(rooms.Enter(new("Extra", board.Code, "", Catalog.Protocol))), "room capacity");

var leader = rooms.Enter(new("Первый", null, "adventure", Catalog.Protocol, level));
var partner = rooms.Enter(new("Второй", leader.Board.Code, "", Catalog.Protocol));
board = rooms.Execute(partner.Token, new("ready", partner.Board.Revision))!;
board = rooms.Execute(leader.Token, new("start", board.Revision))!;
await Reject(() => Task.FromResult(rooms.Enter(new("Третий", board.Code, "", Catalog.Protocol))), "no joining during play");
await Reject(() => Task.FromResult(rooms.Execute(leader.Token, new("choose", board.Revision, Game: "adventure", Map: level))), "no map changes during play");
board = rooms.Execute(leader.Token, new("move", board.Revision, 1))!;
Check(board.Remaining == 1 && board.Turn == 1 && board.Collected == 1, "crystal and turn passed");
clock.Advance(10);
var poll = rooms.Execute(partner.Token, new("poll", 0))!;
Check(poll.Revision == board.Revision && poll.Position == 1 && poll.Turn == 1, "map waits for next player");
board = rooms.Execute(partner.Token, new("move", board.Revision, 0))!;
Check(board.Phase == "end" && board.Remaining == 0 && board.Message.Contains("Ходы закончились"), "team loss");
await Reject(() => Task.FromResult(rooms.Execute(leader.Token, new("move", board.Revision, 1))), "no move after loss");

const int port = 25187;
await using var host = new DirectHost("Host", "adventure", port, loopback: true, map: level);
await host.StartAsync();
var invite = new Invite(IPAddress.Loopback, host.Owner.Board.Code, host.Pin);
Check(Invite.Parse(invite.ToString()) == invite, "invite round trip");
using var impostor = new GuestConnection(invite with { Pin = new string('A', 43) }, port);
try { await impostor.Join("Test"); throw new Exception("wrong certificate accepted"); }
catch (HttpRequestException) { Check(true, "wrong fingerprint refused"); }
using var remote = new GuestConnection(invite, port);
await Reject(() => remote.Join("host"), "duplicate name");
var joined = await remote.Join("Друг");
board = host.Send(new("poll", 0));
Check(board.Members.Length == 2, "TLS join");
var replacement = level with { Title = "Возвращение", Rows = ["E*S", "##.", "..."] };
var choose = new Command("choose", board.Revision, Game: "adventure", Map: replacement);
await Reject(() => remote.Send(choose), "only host selects");
await Reject(() => remote.Send(new("start", board.Revision)), "only host starts");
board = (await remote.Send(new("ready", board.Revision)))!;
board = host.Send(choose with { Revision = board.Revision });
Check(!board.Members[1].Ready && board.Position == 2, "map change resets ready and position");
var preview = (await remote.Send(new("poll", 0)))!;
Check(preview.Offer?.Title == replacement.Title && preview.Map == null, "replacement preview");
var accepted = await new MapTransfer().Resolve(preview, _ => true, remote.Send);
Check(accepted.Map?.Rows.SequenceEqual(replacement.Rows) == true, "replacement map loaded");
await Reject(() => Task.FromResult(host.Send(new("start", board.Revision))), "start requires ready");
board = (await remote.Send(new("ready", board.Revision)))!;
await Reject(() => remote.Send(new("ready", board.Revision - 1)), "stale command", 409);
board = host.Send(new("start", board.Revision));
await Reject(() => remote.Send(new("move", board.Revision, 1)), "out of turn");
await Reject(() => Task.FromResult(host.Send(new("move", board.Revision, 2))), "cannot stay on start");
await Reject(() => Task.FromResult(host.Send(new("move", board.Revision, 0))), "cannot jump to exit");
board = host.Send(new("move", board.Revision, 1));
await Reject(() => Task.FromResult(host.Send(new("move", board.Revision, 0))), "cannot move twice");
board = (await remote.Send(new("move", board.Revision, 0)))!;
Check(board.Phase == "end" && board.Remaining == 0 && board.Message.Contains("Победа"), "team wins on changed map");
var outcome = board.Message;
await remote.Send(new("leave", 0));
board = host.Send(new("poll", 0));
Check(board.Phase == "lobby" && board.Message == outcome && board.Members.Length == 1, "winner leaving preserves result");
board = host.Send(new("start", board.Revision));
Check(board.Phase == "play" && board.Position == 2 && board.Collected == 0, "solo replay after guest leaves");

sealed class TestClock : TimeProvider
{
    DateTimeOffset now = DateTimeOffset.UtcNow;
    public override DateTimeOffset GetUtcNow() => now;
    public void Advance(int seconds) => now = now.AddSeconds(seconds);
    public void AdvanceMs(int milliseconds) => now = now.AddMilliseconds(milliseconds);
}
