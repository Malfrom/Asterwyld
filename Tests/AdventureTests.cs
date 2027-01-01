using System.Text;
using System.Text.Json;
using Asterwyld;

internal static class AdventureTests
{
    private static void Check(bool success, string label)
    {
        if (!success) throw new Exception(label);
        Console.WriteLine("OK adventure " + label);
    }

    private static void Reject<T>(Action action, string label) where T : Exception
    {
        try { action(); }
        catch (T) { Check(true, label); return; }
        throw new Exception(label);
    }

    public static void Run()
    {
        const string json = """
            {"format":1,"title":"Шахта","rows":[".E*","#S^",".*."],"goal":2,"moves":11,"trapCost":2}
            """;
        static AdventureMap Parse(string text) => AdventureMap.Parse(Encoding.UTF8.GetBytes(text));
        var level = Parse(json);
        var described = level with { Description = "От тёмной шахты до выхода над рекой." };
        var info = MapSummary.For(AdventureMap.Parse(MapTransfer.Encode(described)));
        Check(info.Description == described.Description && info.Objective.Contains("11 ходов") &&
            info.Rules.Contains("3 хода"), "preview description, budget and total trap cost");
        var simple = MapSummary.For(level with { Rows=["S*E","...","..."], Goal=1, Moves=21 });
        Check(simple.Objective.Contains("21 ход") && simple.Description.Contains("C1") && simple.Description.Contains("A1") &&
            !simple.Rules.Contains("ловушк") && !simple.Rules.Contains("стен"), "preview omits absent obstacles");
        Check(MapSummary.For(level with { Goal=1 }).Objective.Contains("1 из 2"), "preview partial goal");
        Check(!Encoding.UTF8.GetString(MapTransfer.Encode(level)).Contains("description"), "preview legacy bytes unchanged");
        Reject<RuleError>(() => (level with { Description = new string('я',241) }).Validate(), "preview length limit");
        Reject<RuleError>(() => (level with { Description = "тест\u202E!" }).Validate(), "preview control characters");
        var winter = level with { Music = "ice-pass" };
        Check(AdventureMap.Parse(MapTransfer.Encode(winter)).Music == "ice-pass", "map music survives transfer");
        Reject<RuleError>(() => (level with {Music = "../menu.wav"}).Validate(), "reject audio path");
        var session = new Board("ROOM",1,"adventure",[],"lobby",0,[],0,"",winter);
        Check(Soundtrack.For(null) == Theme.Menu && Soundtrack.For(session) == Theme.Menu, "menu and lobby soundtrack");
        var playing = session with {Phase="play"};
        Check(Soundtrack.For(playing) == Theme.IcePass && Soundtrack.For(playing with {Phase="end"}) == Theme.IcePass,
            "play and results keep the map theme");
        Check(Soundtrack.For(playing with { Map = level with { Title = "Ледяной перевал" } }) == Theme.IcePass,
            "original Ice Pass music");
        Check(Soundtrack.For(playing with {Map=level}) == Theme.Meadow &&
            Soundtrack.For(playing with {Map=level with { Music="none" }}) == Theme.Silent, "map music fallback and opt out");
        Check(Soundtrack.For(playing with { Map = null }) == Theme.Silent, "no map music before download");
        Check(level.StartIndex() == 4 && level.Title == "Шахта", "read UTF-8 map");
        Check(level.Version == null && !System.Text.Encoding.UTF8.GetString(MapTransfer.Encode(level)).Contains("version"),
            "legacy content and hashes preserved");
        foreach (var bad in new [] { "1", "1.0", "v1.0.0", "1.2.3-beta", "01.2.3", "1.2.3/.." })
            Reject<RuleError>(() => (level with { Version = bad }).Validate(), "invalid version " + bad);
        Reject<RuleError>(() => AdventureMap.Parse(new byte[AdventureMap.MaxBytes + 1]), "oversized file");
        Reject<RuleError>(() => Parse(json.Replace("title", "Title")), "wrong field case");
        Reject<RuleError>(() => Parse(json.Replace(",\"trapCost\":2", "")), "missing trapCost");
        Reject<RuleError>(() => Parse(json.Replace("}", ",\"script\":\"x\"}")), "unknown field");
        Reject<RuleError>(() => Parse(json.Replace("}", ",\"goal\":1}")), "duplicate field");
        Reject<RuleError>(() => Parse(json.Replace("11", "\"11\"")), "quoted number");
        Reject<RuleError>(() => (level with { Rows = ["S.E", "*.", "..."] }).Validate(), "uneven rows");
        Reject<RuleError>(() => (level with { Rows = ["S.E", null!, "..."] }).Validate(), "null row");
        Reject<RuleError>(() => (level with { Rows = ["S.E", "*x*", "..."] }).Validate(), "unknown tile");
        Reject<RuleError>(() => (level with { Rows = ["S.E", "*S*", "..."] }).Validate(), "two starts");
        Reject<RuleError>(() => (level with { Rows = ["S**", "###", "..E"] }).Validate(), "exit isolated");
        Reject<RuleError>(() => (level with { Rows = ["S.E", "###", ".**"] }).Validate(), "crystals isolated");
        Reject<RuleError>(() => (level with { Goal = 3 }).Validate(), "goal exceeds available crystals");
        Reject<RuleError>(() => (level with { TrapCost = -1 }).Validate(), "negative trap cost");

        var rooms = new Rooms(TimeProvider.System);
        Welcome Create(AdventureMap? map) => rooms.Enter(new("Ведущий", null, "adventure", Catalog.Protocol, map));
        Reject<RuleError>(() => Create(null), "host must supply a map");
        Reject<RuleError>(() => Create(level with { Moves = 0 }), "host map revalidated");
        var source = Parse(json);
        var host = Create(source);
        source.Rows[0] = "###";
        host.Board.Map!.Rows[0] = "###";
        var code = host.Board.Code;
        Reject<RuleError>(() => rooms.Enter(new("Друг", code, "", Catalog.Protocol, level)), "guest cannot supply map");
        var guest = rooms.Enter(new("Друг", code, "", Catalog.Protocol));
        var board = guest.Board;
        Check(board.Map?.Rows[0] == ".E*" && board.Position == 4, "host map copied into guest snapshot");
        AdventureMap.ValidateBoard(board);
        void Send(Welcome actor, string action, int value = 0, string? game = null, AdventureMap? map = null)
        {
            board = rooms.Execute(actor.Token, new(action, board.Revision, value, game, map))!;
            AdventureMap.ValidateBoard(board);
        }
        Reject<RuleError>(() => Send(guest, "choose", game: "adventure", map: level), "guest cannot switch map");
        Send(guest, "ready");
        Reject<RuleError>(() => Send(host, "choose", game: "adventure", map: level with { Format = 2 }), "invalid replacement");
        Send(host, "start");
        Reject<RuleError>(() => Send(guest, "move", 1), "wrong player");
        Reject<RuleError>(() => Send(host, "move", 2), "diagonal");
        Reject<RuleError>(() => Send(host, "move", 3), "wall");
        Reject<RuleError>(() => Send(host, "move", int.MinValue), "out of range");
        Send(host, "move", 1);
        Check(board.Phase == "play" && board.Remaining == 10 && board.Turn == 1, "exit before goal");
        Send(guest, "move", 4);
        Send(host, "move", 7);
        Send(guest, "move", 4);
        Send(host, "move", 7);
        Check(board.Collected == 1 && board.Cleared == "7", "cannot collect a crystal twice");
        Send(guest, "move", 8);
        Send(host, "move", 5);
        Check(board.Remaining == 2 && board.Turn == 1, "trap consumes extra moves but one turn");
        Reject<RuleError>(() => Send(guest, "move", 6), "no row wrapping");
        Send(guest, "move", 2);
        Check(board.Cleared == "2,7" && board.Collected == 2, "collected indices sorted");
        var copy = JsonSerializer.Deserialize<Board>(JsonSerializer.SerializeToUtf8Bytes(board))!;
        AdventureMap.ValidateBoard(copy);
        Check(copy.Map?.Title == level.Title && copy.Cleared == board.Cleared, "wire round trip");
        Reject<InvalidDataException>(() => AdventureMap.ValidateBoard(copy with { Cleared = "2,2" }), "duplicate network crystal");
        Reject<InvalidDataException>(() => AdventureMap.ValidateBoard(copy with { Map = level with { Goal = 0 } }), "invalid network map");
        Reject<InvalidDataException>(() => AdventureMap.ValidateBoard(copy with { Position = 3 }), "network position on wall");
        Send(host, "move", 1);
        Check(board.Phase == "end" && board.Remaining == 0 && board.Message.Contains("Победа"), "win on last move");
        Send(host, "back");
        Check(board.Position == 4 && board.Cleared == "" && board.Collected == 0 && board.Map != null, "replay reset");
        Send(guest, "ready");
        Send(host, "choose", game: "adventure", map: level with { Moves = 2 });
        Check(!board.Members[1].Ready && board.Map?.Moves == 2, "new map resets readiness");
        Send(guest, "ready");
        Send(host, "start");
        Send(host, "move", 5);
        Check(board.Phase == "end" && board.Remaining == 0 && board.Message.Contains("закончились"), "trap loss clamps at zero");
        Send(host, "back");
        Send(guest, "ready");
        Check(Catalog.Games is [{ Id: "adventure" }, { Id: "bastion" }], "only adventure and Bastion in catalog");
        foreach (var removed in new[] { "pairs", "stones" })
        {
            Check(Catalog.Find(removed) == null, $"no catalog entry for {removed}");
            Reject<RuleError>(() => rooms.Enter(new("Ведущий", null, removed, Catalog.Protocol)), $"cannot create {removed}");
            Reject<RuleError>(() => Send(host, "choose", game: removed), $"cannot select {removed}");
            Reject<RuleError>(() => Send(host, "choose", game: removed, map: level), $"cannot select {removed} with valid map");
            Reject<InvalidDataException>(() => AdventureMap.ValidateBoard(board with { Game = removed, Map = null }), $"invalid {removed} board");
            Reject<InvalidDataException>(() => GuestConnection.ValidateBoard(board with { Game = removed }, guest.Id, code), $"invalid {removed} preview");
        }
        Reject<RuleError>(() => Send(host, "choose", game: "adventure"), "cannot deselect map");
        Send(host, "poll");
        Check(board.Map?.Moves == 2 && board.Members[1].Ready, "rejected changes keep map and readiness");
        Check(board.Cards.SequenceEqual(new int[12]), "empty compatibility cards");
        Reject<InvalidDataException>(() => GuestConnection.ValidateBoard(board with { Cards = [] }, guest.Id, code), "missing compatibility data");
        board.Cards[0] = 1;
        Reject<InvalidDataException>(() => GuestConnection.ValidateBoard(board, guest.Id, code), "nonzero compatibility data");
        Send(host, "start");
        Check(board.Remaining == 2, "independent snapshots");
    }
}
