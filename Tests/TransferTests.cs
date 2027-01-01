using System.Net;
using Asterwyld;

internal static class TransferTests
{
    static void Check(bool success, string name)
    {
        if (!success) throw new Exception(name);
        Console.WriteLine("OK " + name);
    }

    public static async Task Run()
    {
        var map = AdventureMap.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Maps/IcePass/1.0.0/level.asterwyld")));
        map = map with { Version = "2.3.4", Description = "Горная дорога между скалами." };
        var server = new PeerHost("Хост", "adventure", map);
        var join = server.Handle("test-peer", new(1, Catalog.Protocol, "Гость", null));
        var preview = join.Board!;
        var song = MapTrack.Wave(new byte[32000]);
        var musical = map with { Track = MapTrack.Describe("Test",song) };
        var musicalBoard = preview with { Map = musical, Offer = null };
        var musicPreview = MapTransfer.ForPeer(musicalBoard);
        var loads = 0;
        var musicTransfer = new MapTransfer(_ => { loads++; return Task.FromResult(song); });
        Task<Board?> Download(Command cmd) => Task.FromResult<Board?>(MapTransfer.ForPeer(musicalBoard, cmd.AcceptMap));
        Check(musicPreview.Offer?.MusicBytes == song.Length && musicPreview.Map == null, "preview discloses music size only");
        try { await musicTransfer.Resolve(musicPreview, _ => false, Download); throw new Exception("declined music loaded"); }
        catch (RuleError) { Check(loads == 0, "music not requested without consent"); }
        var withTrack = await musicTransfer.Resolve(musicPreview, _ => true, Download);
        var repeated = await musicTransfer.Resolve(musicPreview, _ => throw new Exception("duplicate request"), Download);
        Check(withTrack.Map?.AudioData == song && repeated.Map?.AudioData == song && loads == 1, "guest loads music once");
        try
        {
            await new MapTransfer(_ => Task.FromResult(new byte[song.Length])).Resolve(musicPreview,_=>true,Download);
            throw new Exception("corrupted music accepted");
        }
        catch (RuleError) { Check(true,"guest rejects corrupted music"); }
        Check(preview.Offer?.Version == "2.3.4", "preview includes version before approval");
        Check(preview.Map == null && preview.Offer?.Title == map.Title, "no map in unsolicited P2P response");
        var outsider = server.Handle("stranger", new(2, Catalog.Protocol, null, new("poll",0)));
        Check(outsider.Status == 401, "identity bound to EOS peer");
        var transfer = new MapTransfer();
        int sends = 0;
        Task<Board?> Fetch(Command command)
        {
            sends++;
            var reply = server.Handle("test-peer", new(3, Catalog.Protocol, null, command));
            return Task.FromResult(reply.Board);
        }
        try { await transfer.Resolve(preview, _ => false, Fetch); throw new Exception("accepted despite decline"); }
        catch (RuleError e) { Check(e.Status == 403 && sends == 0, "decline prevents map request"); }
        try
        {
            await transfer.Resolve(preview, _ => true, async cmd => (await Fetch(cmd))! with { Map = map with { Moves = 50 } });
            throw new Exception("accepted changed rules");
        }
        catch (InvalidDataException) { Check(true, "changed map rejected"); }
        try
        {
            var mislabeled = preview with { Offer = preview.Offer! with { Version = "2.3.5" } };
            await new MapTransfer().Resolve(mislabeled, _ => true, _ => Task.FromResult<Board?>(
                mislabeled with { Map = map }));
            throw new Exception("accepted mismatched version");
        }
        catch (InvalidDataException) { Check(true, "version different from approved offer rejected"); }
        var approved = await transfer.Resolve(preview, _ => true, Fetch);
        Check(approved.Map?.Moves == map.Moves && approved.Offer == null, "P2P transfer after consent");
        await transfer.Resolve(preview, _ => throw new Exception("repeat prompt"), Fetch);
        Check(sends == 2, "accepted map cached in room");
        var changed = server.Send(new Command("choose", approved.Revision, Game: "adventure", Map: map with { Moves = 40 }));
        try
        {
            await transfer.Resolve(MapTransfer.ForPeer(changed), _ => false, Fetch);
            throw new Exception("missing consent for replacement");
        }
        catch (RuleError e) { Check(e.Status == 403 && sends == 2, "new consent for new rules"); }
        server.Lost("test-peer");
        Check(server.Send(new("poll",0)).Members.Length == 1, "leave cleans up peer");
        var msg = new PeerResponse(5, join.Player, approved with { Message = new string('Я', 256) });
        var chunks = PacketBuffer.Encode(msg).ToArray();
        var buffer = new PacketBuffer();
        Check(chunks.Length > 1 && chunks.All(c => c.Length <= 1100), "bounded reliable chunks");
        Check(buffer.Read<PeerResponse>(chunks[1]) == null && buffer.Read<PeerResponse>(new byte[1200]) == null,
            "out-of-order and oversized chunks rejected");
        PeerResponse? decoded = null;
        foreach (var chunk in chunks) decoded = buffer.Read<PeerResponse>(chunk);
        Check(decoded?.Board?.Map?.Title == map.Title && decoded.Board.Message == msg.Board!.Message, "fragment round trip");
        const int port = 25189;
        await using var local = new DirectHost("Leader", "adventure", port, true, map);
        await local.StartAsync();
        using var remote = new GuestConnection(new(IPAddress.Loopback, local.Owner.Board.Code, local.Pin), port);
        var welcome = await remote.Join("Player");
        Check(welcome.Board.Map == null && welcome.Board.Offer != null, "LAN preview only");
        var downloaded = await new MapTransfer().Resolve(welcome.Board, _ => true, remote.Send);
        Check(downloaded.Map?.Description == map.Description, "preview author text survives guest transfer");
        Check(downloaded.Map?.Rows.SequenceEqual(map.Rows) == true && downloaded.Map.Version == "2.3.4", "TLS transfer preserves version");
        await remote.Send(new Command("leave",0));
        var board = local.Send(new("poll",0));
        board = local.Send(new("start",board.Revision));
        foreach (var direction in "RRURRDRRURRUULLULLLLUURRRUURRR")
        {
            int step = direction switch { 'U' => -9, 'D' => 9, 'R' => 1, _ => -1 };
            board = local.Send(new("move",board.Revision,board.Position+step));
        }
        Check(board.Phase == "end" && board.Collected == 5 && board.Remaining == 4, "sample solved in 30 moves");
    }
}
