using Epic.OnlineServices;

namespace Asterwyld;

public sealed class OnlineRoom : IOnlineRoom
{
    private sealed class PeerBuffers
    {
        internal readonly PacketBuffer Commands = new();
        internal readonly RealtimeWire Battle = new();
    }

    private readonly EosRuntime runtime;
    private readonly string? bastionVersion;
    private readonly EosLobby lobby;
    private readonly Dictionary<ProductUserId, PeerBuffers> buffers = new();
    private readonly Dictionary<int, TaskCompletionSource<PeerResponse>> requests = new();
    private EosPackets? packets;
    private PeerHost? server;
    private Board? guestBoard;
    private Guid player;
    private int sequence, battleSequence;
    private string code = "";
    private long nextCheck;
    private bool disposed;

    public bool Hosting => server != null;
    public event Action<Guid, string>? BattleReceived;

    public OnlineRoom(EosRuntime runtime, string? bastionVersion = null)
    {
        this.runtime = runtime;
        this.bastionVersion = bastionVersion;
        lobby = new EosLobby(runtime.Platform, runtime.Local);
    }

    public async Task<Welcome> Open(string name, string game, AdventureMap? map, string? invitation)
    {
        if (invitation == null) server = new PeerHost(name, game, map, bastionVersion);
        code = server?.Owner.Board.Code ?? invitation!.Trim().ToUpperInvariant();
        await lobby.Open(code, Hosting).WaitAsync(TimeSpan.FromSeconds(25));
        packets = new EosPackets(runtime.Platform, runtime.Local, code,
            peer => (Hosting || peer == lobby.Owner) && lobby.Contains(peer));
        packets.Received += Receive;
        packets.BattlePacket += ReceiveBattle;
        if (server != null) return server.Owner;
        var joined = await Request(name, null, 25);
        player = joined.Player;
        if (joined.Board == null || joined.Board.Phase != "lobby" ||
            !joined.Board.Members.Any(p => p.Id == player && p.Name == name)) throw new InvalidDataException();
        return new Welcome("", player, joined.Board);
    }

    public void Pump()
    {
        if (disposed || packets == null) return;
        packets.Pump();
        if (Environment.TickCount64 < nextCheck) return;
        nextCheck = Environment.TickCount64 + 2000;
        foreach (var peer in buffers.Keys.ToArray())
        {
            if (lobby.Contains(peer)) continue;
            server?.Lost(peer.ToString());
            buffers.Remove(peer);
        }
    }

    private void Receive(ProductUserId peer, byte[] payload)
    {
        if (!buffers.TryGetValue(peer, out var buffer))
        {
            if (buffers.Count >= Catalog.Limit) return;
            buffers[peer] = buffer = new PeerBuffers();
        }
        if (server != null)
        {
            var request = buffer.Commands.Read<PeerRequest>(payload);
            if (request == null) return;
            var reply = server.Handle(peer.ToString(), request);
            try { foreach (var chunk in PacketBuffer.Encode(reply)) packets!.Send(peer, chunk); }
            catch (RuleError) { /* The peer may have left after the last membership update. */ }
        }
        else if (peer == lobby.Owner && buffer.Commands.Read<PeerResponse>(payload) is { } response &&
                 requests.TryGetValue(response.Id, out var pending))
            pending.TrySetResult(response);
    }

    private void ReceiveBattle(ProductUserId peer, byte[] payload)
    {
        var board = server?.Current ?? guestBoard;
        if (!RealtimeWire.Active(board) || !buffers.TryGetValue(peer, out var buffer)) return;
        Guid? sender = server != null ? server.BattleGuest(peer.ToString())
            : peer == lobby.Owner ? board.Members[0].Id : null;
        if (sender is Guid id && buffer.Battle.Read(payload, !Hosting, RealtimeWire.Match(board)) is { } json)
            BattleReceived?.Invoke(id, json);
    }

    public void SendBattle(string json)
    {
        var board = server?.Current ?? guestBoard;
        if (disposed || packets == null || !RealtimeWire.Active(board) || board.Members.Length < 2) return;
        var frames = RealtimeWire.Encode(json, Hosting, RealtimeWire.Match(board), ++battleSequence);
        if (frames.Length == 0) return;
        foreach (var peer in buffers.Keys)
        {
            if (server != null ? server.BattleGuest(peer.ToString()) == null : peer != lobby.Owner) continue;
            try { packets.SendBattle(peer, frames); }
            catch (RuleError) { /* A missed update is superseded by the next snapshot. */ }
        }
    }

    private async Task<PeerResponse> Request(string? name, Command? command, int timeout)
    {
        ObjectDisposedException.ThrowIf(disposed, this);
        var req = new PeerRequest(++sequence, Catalog.Protocol, name, command);
        var done = new TaskCompletionSource<PeerResponse>(TaskCreationOptions.RunContinuationsAsynchronously);
        requests.Add(req.Id, done);
        try
        {
            foreach (var chunk in PacketBuffer.Encode(req)) packets!.Send(lobby.Owner, chunk);
            var reply = await done.Task.WaitAsync(TimeSpan.FromSeconds(timeout));
            if (reply.Status != 200)
                throw new RuleError(reply.Error is { Length: > 0 and <= 200 } error && !error.Any(char.IsControl)
                    ? error : "Ошибка подключения к комнате.", reply.Status);
            if (command != null && reply.Player != player) throw new InvalidDataException();
            if (command?.Action != "leave")
            {
                if (reply.Board == null) throw new InvalidDataException();
                GuestConnection.ValidateBoard(reply.Board, reply.Player, code, allowBastion: true);
                if (guestBoard != null && guestBoard.Members[0].Id != reply.Board.Members[0].Id)
                    throw new InvalidDataException();
                if (guestBoard == null || guestBoard.Revision < reply.Board.Revision) guestBoard = reply.Board;
            }
            else guestBoard = null;
            return reply;
        }
        finally { requests.Remove(req.Id); }
    }

    public async Task<Board?> Send(Command cmd) =>
        server != null ? server.Send(cmd) : (await Request(null, cmd, 6)).Board;

    public async ValueTask DisposeAsync()
    {
        if (disposed) return;
        disposed = true;
        BattleReceived = null;
        buffers.Clear();
        packets?.Dispose();
        foreach (var pending in requests.Values) pending.TrySetCanceled();
        await lobby.DisposeAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(4));
    }
}
