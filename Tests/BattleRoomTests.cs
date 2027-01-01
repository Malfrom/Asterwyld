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
        var level = new AdventureMap(1, "Тропа", ["E*S", ".##", "..."], 1, 2, 0);
        var local = direct.Enter(entry with { Game = "adventure", Map = level });
        Reject<RuleError>(() => direct.Execute(local.Token, new("choose", local.Board.Revision, Game: "bastion")),
            "direct host cannot switch to Bastion");
        Reject<RuleError>(() => direct.Execute(local.Token, new("hero", local.Board.Revision)), "no heroes in adventure");

        var rooms = new Rooms(TimeProvider.System, allowBastion: true);
        Check(Catalog.Protocol == 8, "Bastion protocol 8");
        Reject<RuleError>(() => rooms.Enter(entry with { Protocol = 7 }), "0.9.0 cannot join a 0.9.1 battle");
        Reject<RuleError>(() => rooms.Enter(entry with { Protocol = 2 }), "previous map protocol requires update");
        Reject<RuleError>(() => rooms.Enter(entry with { Map = level }), "no adventure map in Bastion");
        var host = rooms.Enter(entry);
        var board = host.Board;
        Welcome Join(string name) => rooms.Enter(new(name, board.Code, "", Catalog.Protocol));
        Board Send(Welcome who, string action, int value = 0, string? game = null, AdventureMap? map = null) =>
            board = rooms.Execute(who.Token, new(action, board.Revision, value, game, map))!;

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
        Reject<RuleError>(() => Send(host, "choose", game: "adventure", map: level), "no game change in battle");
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
        Send(host, "choose", game: "adventure", map: level);
        Check(board.Map?.Title == level.Title && board.Position == 2, "switch from battle to adventure");
        Send(guests[0], "ready");
        Reject<RuleError>(() => Send(host, "choose", game: "bastion", map: level), "reject map attached to battle");
        Check(Send(host, "poll").Game == "adventure" && board.Members[1].Ready, "bad switch keeps map readiness");
        Send(host, "choose", game: "bastion");
        Check(board.Map == null && board.Position == 0 && !board.Members[1].Ready, "switch to battle resets map and readiness");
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
        PersistentBattle();
    }

    private static void PersistentBattle()
    {
        var clock = new TestClock();
        var rooms = new Rooms(clock, allowBastion: true, bastionVersion: "0.5.2");
        var owner = rooms.Enter(new("Ведущий", null, "bastion", Catalog.Protocol));
        Welcome Join(string name) => rooms.Enter(new(name, owner.Board.Code, "", Catalog.Protocol));
        Board Poll(Welcome who) => rooms.Execute(who.Token, new("poll", 0))!;
        var first = Join("Первый");
        var second = Join("Второй");
        var third = Join("Третий");
        var board = third.Board;
        Command Dismiss(Guid id) => new("dismiss", board.Revision) { Target = id };
        Reject<RuleError>(() => rooms.Execute(owner.Token, Dismiss(first.Id)), "cannot dismiss a lobby member");
        foreach (var guest in new[] { first, second, third })
            board = rooms.Execute(guest.Token, new("ready", board.Revision))!;
        board = rooms.Execute(owner.Token, new("start", board.Revision))!;
        int revision = board.Revision;
        var original = board.Members;
        Reject<RuleError>(() => rooms.Execute(first.Token, Dismiss(second.Id)), "only the owner can dismiss guests");
        foreach (var id in new[] { owner.Id, Guid.Empty, Guid.NewGuid() })
            Reject<RuleError>(() => rooms.Execute(owner.Token, Dismiss(id)), "dismissal requires an active guest");
        var stale = Dismiss(third.Id);
        rooms.Execute(first.Token, new("leave", 0));
        Reject<RuleError>(() => rooms.Execute(owner.Token, stale), "reject stale dismissal after another departure");
        board = Poll(owner);
        board = rooms.Execute(owner.Token, Dismiss(third.Id))!;
        Reject<RuleError>(() => Poll(third), "dismissal revokes the room session");
        Reject<RuleError>(() => rooms.Execute(owner.Token, Dismiss(third.Id)), "cannot dismiss a guest twice");
        var late = JsonSerializer.Deserialize<Board>(JsonSerializer.Serialize(Poll(second)))!;
        var lineup = late.Lineup!;
        Check(late.Phase == "play" && late.Revision == revision + 2 && lineup.Revision == revision &&
              lineup.Members.SequenceEqual(original) && lineup.Departed(late.Members).SequenceEqual([first.Id, third.Id]),
              "first play poll recovers both departures while retaining the original slots");
        void Validate(Board b) => GuestConnection.ValidateBoard(b, second.Id, late.Code, allowBastion: true);
        Validate(late);
        Reject<InvalidDataException>(() => Validate(late with { Revision = revision }), "inconsistent departure count");
        Reject<InvalidDataException>(() => Validate(late with { Lineup = lineup with
        {
            Members = [original[0], original[1], original[2], original[2]]
        }}), "duplicate original slot");
        Reject<InvalidDataException>(() => Validate(late with { Members = [original[0], original[2] with { Name = "Другой" }] }),
            "active guest differs from the original slot");
        lineup.Members[0] = original[1];
        Check(Poll(owner).Lineup!.Members[0].Id == owner.Id, "lineup snapshots are independent");
        clock.Advance(46);
        rooms.Sweep();
        board = Poll(owner);
        Check(board.Phase == "play" && board.Members.Length == 1 && board.Lineup!.Revision == revision,
            "last guest timing out leaves the owner in battle");
        Reject<RuleError>(() => Join("Новый"), "closed battle cannot accept replacements");
        board = rooms.Execute(owner.Token, new("back", board.Revision))!;
        Check(board.Lineup == null && board.Phase == "lobby", "return to lobby clears the original slots");
        var replacement = Join("Новый");
        board = rooms.Execute(replacement.Token, new("ready", replacement.Board.Revision))!;
        board = rooms.Execute(owner.Token, new("start", board.Revision))!;
        Check(board.Lineup!.Revision > revision && !board.Lineup.Departed(board.Members).Any(),
            "a replay never inherits departures from the previous match");
        rooms.Execute(owner.Token, new("leave", 0));
        Check(Poll(replacement).Phase == "lobby", "owner departure still ends the battle");
    }
}
