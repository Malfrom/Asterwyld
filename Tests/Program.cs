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
MapLibraryTests.Run();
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
var solo = rooms.Enter(new("Ведущий", null, "pairs", Catalog.Protocol));
var board = rooms.Execute(solo.Token, new("start", solo.Board.Revision))!;
var seen = new Dictionary<int, int>();
while (board.Phase != "end")
{
    var match = seen.GroupBy(x => x.Value).FirstOrDefault(g => g.Count() == 2);
    int FirstUnknown() => Enumerable.Range(0, 12).First(i => board.Cards[i] == 0 && !seen.ContainsKey(i));
    int a = match?.First().Key ?? FirstUnknown();
    board = rooms.Execute(solo.Token, new("move", board.Revision, a))!;
    seen[a] = board.Cards[a];
    int b = seen.Where(p => p.Key != a && p.Value == board.Cards[a]).Select(p => p.Key).DefaultIfEmpty(-1).First();
    if (b < 0) b = FirstUnknown();
    board = rooms.Execute(solo.Token, new("move", board.Revision, b))!;
    seen[b] = board.Cards[b];
    if (seen[a] == seen[b]) { seen.Remove(a); seen.Remove(b); }
    clock.Advance(2);
    board = rooms.Execute(solo.Token, new("poll", 0))!;
}
Check(board.Cards.All(c => c != 0) && board.Message.Contains("Победа"), "pairs completed with visible information");
rooms.Execute(solo.Token, new("back", board.Revision));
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

// A fixed shuffle makes it possible to repeat a known mismatch until the last turn.
var pairs = new Rooms(clock, new Random(42));
var leader = pairs.Enter(new("Первый", null, "pairs", Catalog.Protocol));
var partner = pairs.Enter(new("Второй", leader.Board.Code, "", Catalog.Protocol));
board = pairs.Execute(partner.Token, new("ready", partner.Board.Revision))!;
board = pairs.Execute(leader.Token, new("start", board.Revision))!;
await Reject(() => Task.FromResult(pairs.Enter(new("Третий", board.Code, "", Catalog.Protocol))), "no joining during play");
await Reject(() => Task.FromResult(pairs.Execute(leader.Token, new("move", board.Revision, 12))), "invalid card index");
board = pairs.Execute(leader.Token, new("move", board.Revision, 0))!;
Check(board.Remaining == 15 && board.Turn == 0 && board.Cards.Count(c => c != 0) == 1, "first flip keeps turn");
await Reject(() => Task.FromResult(pairs.Execute(leader.Token, new("move", board.Revision, 0))), "same card twice");
board = pairs.Execute(leader.Token, new("move", board.Revision, 1))!;
await Reject(() => Task.FromResult(pairs.Execute(leader.Token, new("move", board.Revision, 2))), "no third flip");
clock.AdvanceMs(1699);
board = pairs.Execute(partner.Token, new("poll", 0))!;
Check(board.Phase == "reveal" && board.Turn == 0 && board.Remaining == 14 &&
    board.Cards[0] != board.Cards[1] && board.Cards.Count(c => c != 0) == 2, "mismatch visible at 1699 ms");
clock.AdvanceMs(1);
board = pairs.Execute(partner.Token, new("poll", 0))!;
Check(board.Phase == "play" && board.Turn == 1 && board.Cards.All(c => c == 0), "mismatch hidden and turn passed at 1700 ms");
for (int turn = 1; turn < 15; turn++)
{
    var token = turn % 2 == 0 ? leader.Token : partner.Token;
    board = pairs.Execute(token, new("move", board.Revision, 0))!;
    board = pairs.Execute(token, new("move", board.Revision, 1))!;
    clock.AdvanceMs(1700);
    board = pairs.Execute(token, new("poll", 0))!;
}
Check(board.Phase == "end" && board.Remaining == 0 && board.Message.Contains("Ходы закончились"), "loss after 15 mismatches");
await Reject(() => Task.FromResult(pairs.Execute(leader.Token, new("move", board.Revision, 0))), "no move after loss");

const int port = 25187;
await using var host = new DirectHost("Host", "pairs", port, loopback: true);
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
await Reject(() => remote.Send(new("choose", board.Revision, Game: "stones")), "only host selects");
await Reject(() => remote.Send(new("start", board.Revision)), "only host starts");
board = (await remote.Send(new("ready", board.Revision)))!;
board = host.Send(new("choose", board.Revision, Game: "stones"));
Check(!board.Members[1].Ready, "ready reset");
await Reject(() => Task.FromResult(host.Send(new("start", board.Revision))), "start requires ready");
board = (await remote.Send(new("ready", board.Revision)))!;
await Reject(() => remote.Send(new("ready", board.Revision - 1)), "stale command", 409);
board = host.Send(new("start", board.Revision));
await Reject(() => remote.Send(new("move", board.Revision, 1)), "out of turn");
await Reject(() => Task.FromResult(host.Send(new("move", board.Revision, 0))), "must take at least one stone");
await Reject(() => Task.FromResult(host.Send(new("move", board.Revision, 4))), "cannot take four stones");
while (board.Remaining > 1)
{
    var move = new Command("move", board.Revision, Math.Min(3, board.Remaining - 1));
    board = board.Turn == 0 ? host.Send(move) : (await remote.Send(move))!;
}
await Reject(() => remote.Send(new("move", board.Revision, 2)), "cannot take more than remain");
board = (await remote.Send(new("move", board.Revision, 1)))!;
Check(board.Phase == "end" && board.Remaining == 0 && board.Message.Contains("Друг"), "last stone wins");
var outcome = board.Message;
await remote.Send(new("leave", 0));
board = host.Send(new("poll", 0));
Check(board.Phase == "lobby" && board.Message == outcome && board.Members.Length == 1, "winner leaving preserves result");
await Reject(() => Task.FromResult(host.Send(new("start", board.Revision))), "stones requires two players");

sealed class TestClock : TimeProvider
{
    DateTimeOffset now = DateTimeOffset.UtcNow;
    public override DateTimeOffset GetUtcNow() => now;
    public void Advance(int seconds) => now = now.AddSeconds(seconds);
    public void AdvanceMs(int milliseconds) => now = now.AddMilliseconds(milliseconds);
}
