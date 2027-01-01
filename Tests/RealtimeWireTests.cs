using Asterwyld;
using System.Buffers.Binary;
using System.IO.Compression;
using System.Text;

public static class RealtimeWireTests
{
    private static void Check(bool success, string label)
    {
        if (!success) throw new Exception(label);
        Console.WriteLine("OK " + label);
    }

    public static void Run()
    {
        var host = new PeerHost("Хост", "bastion", null);
        var join = host.Handle("guest", new(1, Catalog.Protocol, "Гость", null));
        Check(join.Status == 200 && host.BattleGuest("guest") == null, "battle disabled in lobby");
        var hero = host.Handle("guest", new(2, Catalog.Protocol, null, new("hero", join.Board!.Revision, 2)));
        Check(hero.Board?.Members[1].Hero == "Oshd", "EOS guest can choose a hero");
        var ready = host.Handle("guest", new(3, Catalog.Protocol, null, new("ready", hero.Board!.Revision)));
        var play = host.Send(new("start", ready.Board!.Revision));
        int match = play.Revision;
        Check(host.BattleGuest("guest") == join.Player && host.BattleGuest("unknown") == null &&
              !RealtimeWire.Active(play with { Game = "adventure" }) && !RealtimeWire.Active(play with { Phase = "end" }),
              "only authenticated players in an active bastion match");

        static string Message(string data) => "{\"x\":\"" + data + "\"}";
        var input = Message(new string('Я', 252));
        var packet = RealtimeWire.Encode(input, false, match, 1).Single();
        var guestWire = new RealtimeWire();
        Check(Encoding.UTF8.GetByteCount(input) == 512 && RealtimeWire.Encode(input + " ", false, match, 2).Length == 0 &&
              guestWire.Read(packet, true, match) == null && guestWire.Read(packet, false, match - 1) == null &&
              guestWire.Read(packet, false, match) == input && guestWire.Read(packet, false, match) == null,
              "input byte cap, role, revision and replay checks");

        var bytes = new byte[49146];
        new Random(11).NextBytes(bytes);
        var json = Message(Convert.ToBase64String(bytes));
        var frames = RealtimeWire.Encode(json, true, match, 2);
        Check(json.Length == 65536 && frames.Length > 1 && frames.All(f => f.Length <= 1100) &&
              RealtimeWire.Encode(json + " ", true, match, 3).Length == 0, "64 KiB state in bounded EOS fragments");
        var wire = new RealtimeWire();
        Check(wire.Read(frames[1], true, match) == null && wire.Read(frames[0], false, match) == null &&
              wire.Read(frames[0], true, match) == null && wire.Read(frames[1][..^1], true, match) == null &&
              wire.Read(frames[1], true, match + 1) == null, "reject wrong role, order, length and match");
        var mixed = frames[1].ToArray();
        BinaryPrimitives.WriteInt32LittleEndian(mixed.AsSpan(8), 3);
        Check(wire.Read(mixed, true, match) == null, "reject splicing between updates");
        string? decoded = null;
        foreach (var frame in frames.Skip(1)) decoded = wire.Read(frame, true, match);
        Check(decoded == json, "exact snapshot round trip");

        var repeated = Message(new string('x', 65528));
        var small = RealtimeWire.Encode(repeated, true, match, 3).Single();
        Check(small.Length < 256 && wire.Read(small, true, match) == repeated &&
              wire.Read(frames[0], true, match) == null, "compressed snapshot and stale sequence");
        var tooLarge = Encoding.UTF8.GetBytes(repeated + " ");
        var forged = new byte[1100];
        small.AsSpan(0, 20).CopyTo(forged);
        if (!BrotliEncoder.TryCompress(tooLarge, forged.AsSpan(20), out int count)) throw new Exception();
        BinaryPrimitives.WriteInt32LittleEndian(forged.AsSpan(12), count);
        Check(new RealtimeWire().Read(forged[..(20 + count)], true, match) == null,
              "reject excessive decompressed length");

        var invalid = packet.ToArray();
        invalid[^1] = (byte)'!';
        var malformed = packet.ToArray();
        malformed[28] = 0xff;
        var badTotal = packet.ToArray();
        BinaryPrimitives.WriteInt32LittleEndian(badTotal.AsSpan(12), int.MaxValue);
        Check(new RealtimeWire().Read(invalid, false, match) == null &&
              new RealtimeWire().Read(malformed, false, match) == null &&
              new RealtimeWire().Read(badTotal, false, match) == null &&
              RealtimeWire.Encode("[]", true, match, 1).Length == 0, "reject malformed JSON, UTF-8 and headers");
        Check(RealtimeWire.Encode(Message(@"\ud800"), false, match, 2).Length == 0 &&
              RealtimeWire.Encode(Message(@"\ud83d\ude00"), false, match, 2).Length == 1,
              "only valid escaped Unicode reaches the web view");

        host.Lost("guest");
        Check(host.BattleGuest("guest") == null && host.Current.Phase == "lobby" && host.Current.Revision > match,
              "disconnect closes battle channel immediately");
        FullRoom(json);
        Departure();
    }

    private static void Departure()
    {
        var host = new PeerHost("Хост", "bastion", null, "0.5.1");
        Guid Join(string peer)
        {
            var joined = host.Handle(peer, new(1, Catalog.Protocol, peer, null));
            host.Handle(peer, new(2, Catalog.Protocol, null, new("ready", host.Current.Revision)));
            return joined.Player;
        }
        var lost = Join("A");
        var removed = Join("B");
        var retained = Join("C");
        var start = host.Send(new("start", host.Current.Revision));
        var input = RealtimeWire.Encode("{}", false, RealtimeWire.Match(start), 1).Single();
        var unauthorized = new Command("dismiss", start.Revision) { Target = retained };
        Check(host.Handle("B", new(3, Catalog.Protocol, null, unauthorized)).Status == 400 &&
            host.BattleGuest("C") == retained, "EOS peer command cannot dismiss a guest");
        host.Lost("A");
        host.Lost("A");
        Check(host.Current.Phase == "play" && host.BattleGuest("A") == null &&
              host.Current.Revision == start.Revision + 1, "transport loss revokes only the missing peer");
        host.Send(new("dismiss", host.Current.Revision) { Target = removed });
        Check(host.BattleGuest("B") == null && host.Handle("B", new(4, Catalog.Protocol, null, new("poll", 0))).Status == 403,
            "dismissed guest loses the battle channel and receives a departure reason");
        var response = host.Handle("C", new(5, Catalog.Protocol, null, new("poll", 0)));
        var commands = new PacketBuffer();
        PeerResponse? reply = null;
        foreach (var packet in PacketBuffer.Encode(response)) reply = commands.Read<PeerResponse>(packet);
        var board = reply!.Board!;
        GuestConnection.ValidateBoard(board, retained, start.Code, allowBastion: true);
        var wire = new RealtimeWire();
        Check(board.Lineup!.Departed(board.Members).SequenceEqual([lost, removed]) &&
              wire.Read(input, false, RealtimeWire.Match(board)) == "{}",
              "remaining guest's input stays in the same match across roster changes");
        var leave = host.Handle("C", new(6, Catalog.Protocol, null, new("leave", 0)));
        Check(leave.Status == 200 && host.Current.Members.Length == 1 && RealtimeWire.Active(host.Current),
            "explicit EOS departure keeps the owner playing");
        host.Send(new("back", host.Current.Revision));
        var replay = host.Send(new("start", host.Current.Revision));
        Check(new RealtimeWire().Read(input, false, RealtimeWire.Match(replay)) == null,
            "old battle packets cannot cross into a replay");
    }

    private static void FullRoom(string snapshot)
    {
        var host = new PeerHost("Ведущий", "bastion", null);
        var members = new Dictionary<string, Guid>();
        for (int i = 1; i < 8; ++i)
        {
            string peer = $"peer-{i}";
            var join = host.Handle(peer, new(1, Catalog.Protocol, new string('Я', 17) + i, null));
            members.Add(peer, join.Player);
            host.Handle(peer, new(2, Catalog.Protocol, null, new("hero", host.Current.Revision, 17 + i)));
            host.Handle(peer, new(3, Catalog.Protocol, null, new("ready", host.Current.Revision)));
        }
        Check(host.Handle("overflow", new(1, Catalog.Protocol, "Девятый", null)).Status == 400,
            "EOS peer host enforces room capacity");
        var play = host.Send(new("start", host.Current.Revision));
        var frames = RealtimeWire.Encode(snapshot, true, play.Revision, 1);
        foreach (var (peer, id) in members)
        {
            var response = host.Handle(peer, new(4, Catalog.Protocol, null, new("poll", 0)));
            var commands = new PacketBuffer();
            PeerResponse? reply = null;
            foreach (var packet in PacketBuffer.Encode(response)) reply = commands.Read<PeerResponse>(packet);
            var board = reply!.Board!;
            GuestConnection.ValidateBoard(board, id, play.Code, allowBastion: true);
            var wire = new RealtimeWire();
            string? decoded = null;
            foreach (var frame in frames) decoded = wire.Read(frame, true, board.Revision);
            if (host.BattleGuest(peer) != id || board.Members.Length != 8 || decoded != snapshot)
                throw new Exception("incomplete EOS delivery");
        }
        Check(play.Members[^1].Hero == "N00W", "seven EOS guests decode the full roster and 64 KiB snapshot");
    }
}
