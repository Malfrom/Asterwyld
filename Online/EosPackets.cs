using Epic.OnlineServices;
using Epic.OnlineServices.P2P;
using Epic.OnlineServices.Platform;

namespace Asterwyld;

public sealed class EosPackets : IDisposable
{
    private const byte Channel = 0;
    private const int MaxPayload = 1100;
    private const int PacketsPerPump = 32;
    private const int LobbyGraceMs = 15_000;

    private readonly PlatformInterface platform;
    private readonly P2PInterface p2p;
    private readonly ProductUserId local;
    private readonly Func<ProductUserId, bool> allowed;
    private readonly SocketId socket;
    private readonly Dictionary<ProductUserId, long> pending = new();
    private readonly byte[] buffer = new byte[P2PInterface.MAX_PACKET_SIZE];
    private SocketId receivedSocket;
    private ReceivePacketOptions receive;
    private ulong notification;
    private bool online;
    private bool disposed;

    public event Action<ProductUserId, byte[]>? Received;

    public EosPackets(PlatformInterface platform, ProductUserId local, string roomCode,
        Func<ProductUserId, bool> allowed)
    {
        if (string.IsNullOrEmpty(roomCode) || roomCode.Length >= P2PInterface.SOCKETID_SOCKETNAME_SIZE ||
            !roomCode.All(char.IsAsciiLetterOrDigit))
            throw new RuleError("Некорректный код комнаты EOS.");

        this.platform = platform;
        this.local = local;
        this.allowed = allowed;
        socket = new SocketId { SocketName = roomCode };
        p2p = platform.GetP2PInterface() ?? throw new RuleError("Сеть EOS недоступна.");
        var relay = new SetRelayControlOptions { RelayControl = RelayControl.AllowRelays };
        var result = p2p.SetRelayControl(ref relay);
        if (result != Result.Success) throw new RuleError($"Не удалось настроить сеть EOS ({result}).");
        receive = new ReceivePacketOptions
        {
            LocalUserId = local, RequestedChannel = Channel, MaxDataSizeBytes = (uint)buffer.Length
        };
        online = platform.GetNetworkStatus() == NetworkStatus.Online;
        Subscribe();
    }

    private void Subscribe()
    {
        if (notification != Common.INVALID_NOTIFICATIONID)
            p2p.RemoveNotifyPeerConnectionRequest(notification);
        var options = new AddNotifyPeerConnectionRequestOptions { LocalUserId = local, SocketId = socket };
        notification = p2p.AddNotifyPeerConnectionRequest(ref options, this, OnRequest);
        if (notification == Common.INVALID_NOTIFICATIONID)
            throw new RuleError("Не удалось включить приём подключений EOS.");
    }

    private void OnRequest(ref OnIncomingConnectionRequestInfo request)
    {
        if (disposed || request.LocalUserId != local || request.SocketId?.SocketName != socket.SocketName ||
            request.RemoteUserId == null || request.RemoteUserId == local ||
            pending.Count >= P2PInterface.MAX_CONNECTIONS) return;

        // EOS can deliver this callback before the lobby membership update.
        pending.TryAdd(request.RemoteUserId, Environment.TickCount64 + LobbyGraceMs);
    }

    private void ProcessRequests()
    {
        long now = Environment.TickCount64;
        foreach (var (peer, deadline) in pending)
        {
            if (now >= deadline)
            {
                pending.Remove(peer);
                var close = new CloseConnectionOptions { LocalUserId = local, RemoteUserId = peer, SocketId = socket };
                p2p.CloseConnection(ref close);
                continue;
            }
            if (!allowed(peer)) continue;
            var accept = new AcceptConnectionOptions { LocalUserId = local, RemoteUserId = peer, SocketId = socket };
            if (p2p.AcceptConnection(ref accept) == Result.Success) pending.Remove(peer);
        }
    }

    public void Pump()
    {
        if (disposed) return;
        bool connected = platform.GetNetworkStatus() == NetworkStatus.Online;
        if (connected && !online) Subscribe();
        online = connected;
        ProcessRequests();

        for (int i = 0; i < PacketsPerPump && !disposed; ++i)
        {
            // ReceivePacket mutates a supplied peer handle. Never reuse a handle given to Received.
            ProductUserId peer = null!;
            var result = p2p.ReceivePacket(ref receive, ref peer, ref receivedSocket,
                out byte channel, new ArraySegment<byte>(buffer), out uint size);
            if (result == Result.NotFound) break;
            if (result != Result.Success) throw new RuleError($"Ошибка приёма данных EOS ({result}).");
            if (channel != Channel || receivedSocket.SocketName != socket.SocketName ||
                size is 0 or > MaxPayload || peer == null || peer == local || !allowed(peer)) continue;
            Received?.Invoke(peer, buffer.AsSpan(0, (int)size).ToArray());
        }
    }

    public void Send(ProductUserId target, byte[] payload)
    {
        if (disposed) throw new RuleError("Соединение EOS закрыто.");
        if (target == null || target == local || !allowed(target))
            throw new RuleError("Игрок недоступен в этой комнате.");
        if (payload is not { Length: > 0 and <= MaxPayload })
            throw new RuleError($"Размер пакета должен быть от 1 до {MaxPayload} байт.");

        var options = new SendPacketOptions
        {
            LocalUserId = local, RemoteUserId = target, SocketId = socket, Channel = Channel,
            Data = new ArraySegment<byte>(payload), Reliability = PacketReliability.ReliableOrdered,
            AllowDelayedDelivery = true, DisableAutoAcceptConnection = false
        };
        var result = p2p.SendPacket(ref options);
        if (result != Result.Success) throw new RuleError($"Не удалось отправить пакет EOS ({result}).");
        pending.Remove(target);
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        Received = null;
        pending.Clear();
        if (notification != Common.INVALID_NOTIFICATIONID)
            p2p.RemoveNotifyPeerConnectionRequest(notification);
        var close = new CloseConnectionsOptions { LocalUserId = local, SocketId = socket };
        p2p.CloseConnections(ref close);
    }
}
