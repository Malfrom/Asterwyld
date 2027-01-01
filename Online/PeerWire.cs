using System.Buffers.Binary;
using System.Text.Json;

namespace Asterwyld;

// The EOS socket supplies the authenticated peer identity. LAN bearer tokens never leave the host.
internal record PeerRequest(int Id, int Protocol, string? Name, Command? Command);
internal record PeerResponse(int Id, Guid Player, Board? Board, int Status = 200, string? Error = null);

internal sealed class PeerHost
{
    private readonly Rooms rooms;
    private readonly Dictionary<string, Welcome> players = new();
    private readonly HashSet<string> dismissed = [];
    public Welcome Owner { get; }
    public Board Current { get; private set; }

    public Guid? BattleGuest(string peer) =>
        RealtimeWire.Active(Current) && players.TryGetValue(peer, out var player) &&
        Current.Members.Any(m => m.Id == player.Id) ? player.Id : null;

    public PeerHost(string name, string game, AdventureMap? map, string? bastionVersion = null)
    {
        rooms = new(TimeProvider.System, allowBastion: true, bastionVersion: bastionVersion);
        Owner = rooms.Enter(new Entry(name, null, game, Catalog.Protocol, map));
        Current = Owner.Board;
    }

    public Board Send(Command cmd)
    {
        rooms.Sweep();
        try { Current = rooms.Execute(Owner.Token, cmd)!; }
        catch (RuleError)
        {
            // A sweep may have ended this match and invalidated the pending command.
            Current = rooms.Execute(Owner.Token, new("poll", 0))!;
            throw;
        }
        if (Current.Lineup == null) dismissed.Clear();
        foreach (var peer in players.Keys.ToArray())
        {
            var id = players[peer].Id;
            if (Current.Members.Any(m => m.Id == id)) continue;
            if (cmd.Action == "dismiss" && cmd.Target == id) dismissed.Add(peer);
            players.Remove(peer);
        }
        return Current;
    }

    public PeerResponse Handle(string peer, PeerRequest req)
    {
        try
        {
            if (req.Protocol != Catalog.Protocol) throw new RuleError("Обновите Asterwyld до версии ведущего.");
            if (dismissed.Contains(peer)) throw new RuleError("Ведущий исключил вас из боя.", 403);
            if (req.Command == null)
            {
                if (players.ContainsKey(peer)) throw new RuleError("Вы уже подключены к комнате.");
                var login = rooms.Enter(new Entry(req.Name ?? "", Owner.Board.Code, "", req.Protocol));
                players[peer] = login;
                Current = login.Board;
                return new(req.Id, login.Id, MapTransfer.ForPeer(login.Board));
            }
            if (!players.TryGetValue(peer, out var player)) throw new RuleError("Вход в комнату истёк.", 401);
            var cmd = req.Command;
            if (cmd.Map != null || cmd.Action is not ("move" or "leave" or "ready" or "poll" or "hero"))
                throw new RuleError("Действие недоступно.");
            var board = rooms.Execute(player.Token, cmd);
            if (board == null) Forget(peer);
            else Current = board;
            return new(req.Id, player.Id, board == null ? null : MapTransfer.ForPeer(board, cmd.AcceptMap));
        }
        catch (RuleError e)
        {
            if (e.Status == 401 && players.ContainsKey(peer)) Forget(peer);
            return new(req.Id, Guid.Empty, null, e.Status, e.Message);
        }
    }

    private void Forget(string peer)
    {
        players.Remove(peer);
        // Revoke the peer before processing any more battle packets.
        Current = rooms.Execute(Owner.Token, new("poll", 0))!;
    }

    public void Lost(string peer)
    {
        if (!players.TryGetValue(peer, out var player)) return;
        try { rooms.Execute(player.Token, new Command("leave", 0)); }
        catch (RuleError e) when (e.Status == 401) { }
        Forget(peer);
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
