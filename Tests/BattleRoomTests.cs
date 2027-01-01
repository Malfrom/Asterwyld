using Asterwyld;
using System.Text.Json;

internal static class BattleRoomTests
{
    private static void Check(bool success, string label)
    {
        if (!success) throw new Exception(label);
        Console.WriteLine("OK " + label);
    }

    private static void Reject<T>(Action action, string label) where T : Exception
    {
        try { action(); }
        catch (T) { Check(true, label); return; }
        throw new Exception(label);
    }

    public static void Run()
    {
        var entry = new Entry("Хост", null, "bastion", Catalog.Protocol);
        var direct = new Rooms(TimeProvider.System);
        Reject<RuleError>(() => direct.Enter(entry), "no Bastion on a direct host");
        var local = direct.Enter(entry with { Game = "pairs" });
        Reject<RuleError>(() => direct.Execute(local.Token, new("choose", local.Board.Revision, Game: "bastion")),
            "direct host cannot switch to Bastion");
        Reject<RuleError>(() => direct.Execute(local.Token, new("hero", local.Board.Revision)), "no heroes in pairs");

        var rooms = new Rooms(TimeProvider.System, allowBastion: true);
        Reject<RuleError>(() => rooms.Enter(entry with { Protocol = 3 }), "previous protocol requires update");
        var host = rooms.Enter(entry);
        var board = host.Board;
        Welcome Join(string name) => rooms.Enter(new(name, board.Code, "", Catalog.Protocol));
        Board Send(Welcome who, string action, int value = 0, string? game = null) =>
            board = rooms.Execute(who.Token, new(action, board.Revision, value, game))!;

        Check(Send(host, "start").Phase == "play" && board.Members.Single().Hero == "Hpal", "solo default hero");
        Reject<RuleError>(() => Join("Друг"), "no joining a running battle");
        Send(host, "back");
        var guest = Join("Друг");
        board = guest.Board;
        Send(host, "hero", 2);
        Send(guest, "ready");
        Reject<RuleError>(() => Send(guest, "hero", 25), "unknown hero rejected");
        Reject<RuleError>(() => Send(guest, "hero", -1), "negative hero index rejected");
        Send(guest, "hero", 1);
        Check(board.Members[0].Hero == "Oshd" && board.Members[1] is { Hero: "Obla", Ready: false },
            "hero choice belongs to the sender and cancels readiness");
        Reject<RuleError>(() => Send(host, "start"), "ready required after hero change");
        Send(guest, "ready");
        Send(host, "start");
        var revision = board.Revision;
        Reject<RuleError>(() => Send(host, "move"), "no turn commands in battle");
        Reject<RuleError>(() => Send(host, "choose", game: "pairs"), "no game change in battle");
        Reject<RuleError>(() => Send(guest, "hero"), "no hero change in battle");
        Reject<RuleError>(() => Send(guest, "back"), "guest cannot restart a battle");
        Check(Send(guest, "poll").Revision == revision && board.Phase == "play" && board.Remaining == 0,
            "battle revision is stable");

        void Validate(Board b) => GuestConnection.ValidateBoard(b, guest.Id, board.Code, allowBastion: true);
        Validate(JsonSerializer.Deserialize<Board>(JsonSerializer.Serialize(board))!);
        Reject<InvalidDataException>(() => GuestConnection.ValidateBoard(board, guest.Id, board.Code),
            "LAN guest rejects Bastion");
        Reject<InvalidDataException>(() => Validate(board with { Phase = "reveal" }), "battle has no reveal phase");
        Reject<InvalidDataException>(() => Validate(board with { Remaining = 15 }), "battle has no turns");
        Reject<InvalidDataException>(() => Validate(board with
        {
            Members = [board.Members[0], board.Members[1] with { Hero = "unknown" }]
        }), "unknown remote hero rejected");

        Send(host, "back");
        Check(board.Phase == "lobby" && board.Members.All(m => !m.Ready), "back resets battle readiness");
        Send(guest, "ready");
        Send(host, "start");
        Check(board.Revision > revision, "replay has a distinct revision");
        rooms.Execute(guest.Token, new("leave", 0));
        Check(Send(host, "poll").Phase == "lobby" && board.Members.Length == 1, "departure stops battle");
        var guests = new List<Welcome>();
        for (int i = 1; i < 8; ++i)
        {
            guests.Add(Join("Игрок" + i));
            board = guests[^1].Board;
        }
        Reject<RuleError>(() => Join("Девятый"), "Bastion rejects the ninth player");
        Send(host, "choose", game: "pairs");
        Send(host, "choose", game: "bastion");
        Check(Catalog.Heroes.Distinct().Count() == 25 && Catalog.Heroes[^1] == "N00W", "25 distinct heroes");
        for (int i = 0; i < 25; ++i)
        {
            Send(guests[^1], "hero", i);
            if (board.Members[^1].Hero != Catalog.Heroes[i]) throw new Exception("hero order");
            GuestConnection.ValidateBoard(board, guests[^1].Id, board.Code, allowBastion: true);
        }
        foreach (var member in guests) Send(member, "ready");
        Send(host, "start");
        Check(board.Phase == "play" && board.Members.Length == 8 && board.Members[^1].Hero == "N00W",
            "eight ready players can switch to Bastion, choose all heroes and start");
        Reject<InvalidDataException>(() => GuestConnection.ValidateBoard(board with
        {
            Members = [.. board.Members, new Member(Guid.NewGuid(), "Лишний", false)]
        }, guests[^1].Id, board.Code, allowBastion: true), "oversized battle board rejected");
    }
}
