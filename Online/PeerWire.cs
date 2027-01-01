using System.Buffers.Binary;
using System.Text.Json;

namespace Asterwyld;

// The EOS socket supplies the authenticated peer identity. LAN bearer tokens never leave the host.
internal record PeerRequest(int Id, int Protocol, string? Name, Command? Command);
internal record PeerResponse(int Id, Guid Player, Board? Board, int Status = 200, string? Error = null);

internal sealed class PeerHost
{
    private readonly Rooms rooms = new(TimeProvider.System);
    private readonly Dictionary<string, Welcome> players = new();
    public Welcome Owner { get; }

    public PeerHost(string name, string game, AdventureMap? map)
    {
        Owner = rooms.Enter(new Entry(name, null, game, Catalog.Protocol, map));
    }

    public Board Send(Command cmd)
    {
        rooms.Sweep();
        var board = rooms.Execute(Owner.Token, cmd)!;
        foreach (var peer in players.Keys.ToArray())
            if (!board.Members.Any(m => m.Id == players[peer].Id)) players.Remove(peer);
        return board;
    }

    public PeerResponse Handle(string peer, PeerRequest req)
    {
        try
        {
            if (req.Protocol != Catalog.Protocol) throw new RuleError("Обновите Asterwyld до версии ведущего.");
            if (req.Command == null)
            {
                if (players.ContainsKey(peer)) throw new RuleError("Вы уже подключены к комнате.");
                var login = rooms.Enter(new Entry(req.Name ?? "", Owner.Board.Code, "", req.Protocol));
                players[peer] = login;
                return new(req.Id, login.Id, MapTransfer.ForPeer(login.Board));
            }
            if (!players.TryGetValue(peer, out var player)) throw new RuleError("Вход в комнату истёк.", 401);
            var cmd = req.Command;
            if (cmd.Map != null || cmd.Action is not ("move" or "leave" or "ready" or "poll"))
                throw new RuleError("Действие недоступно.");
            var board = rooms.Execute(player.Token, cmd);
            if (board == null) players.Remove(peer);
            return new(req.Id, player.Id, board == null ? null : MapTransfer.ForPeer(board, cmd.AcceptMap));
        }
        catch (RuleError e) { return new(req.Id, Guid.Empty, null, e.Status, e.Message); }
    }

    public void Lost(string peer)
    {
        if (players.Remove(peer, out var player))
        {
            try { rooms.Execute(player.Token, new Command("leave", 0)); }
            catch (RuleError e) when (e.Status == 401) { }
        }
    }
}

// One bounded in-progress message per sender on an ordered reliable channel.
internal sealed class PacketBuffer
{
    private const int Chunk = 1092, Limit = 8192;
    private byte[]? pending;
    private int used;
    internal static IEnumerable<byte[]> Encode<T>(T message)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(message);
        if (bytes.Length > Limit) throw new InvalidDataException();
        for (int offset = 0; offset < bytes.Length; offset += Chunk)
        {
            int length = Math.Min(Chunk, bytes.Length - offset);
            var frame = new byte[8 + length];
            BinaryPrimitives.WriteInt32LittleEndian(frame, bytes.Length);
            BinaryPrimitives.WriteInt32LittleEndian(frame.AsSpan(4), offset);
            bytes.AsSpan(offset, length).CopyTo(frame.AsSpan(8));
            yield return frame;
        }
    }

    internal T? Read<T>(byte[] frame) where T : class
    {
        if (frame.Length is <= 8 or > Chunk + 8) return null;
        int total = BinaryPrimitives.ReadInt32LittleEndian(frame);
        int offset = BinaryPrimitives.ReadInt32LittleEndian(frame.AsSpan(4));
        if (total is <= 0 or > Limit || offset < 0 || offset >= total ||
            frame.Length - 8 != Math.Min(Chunk, total - offset)) return null;
        if (offset == 0) { pending = new byte[total]; used = 0; }
        if (pending == null || pending.Length != total || used != offset) return null;
        frame.AsSpan(8).CopyTo(pending.AsSpan(used));
        used += frame.Length - 8;
        if (used != total) return null;
        var complete = pending;
        pending = null;
        try { return JsonSerializer.Deserialize<T>(complete); }
        catch (JsonException) { return null; }
    }
}
