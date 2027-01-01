using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;

internal sealed class Relay
{
    const int MaxFrame = 128 * 1024;
    const int MaxState = 64 * 1024, MaxInput = 512, Capacity = 8;
    const string Alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    static readonly JsonDocumentOptions JsonOptions = new() { MaxDepth = 32, AllowDuplicateProperties = false };
    static readonly HashSet<string> Kinds = ReadKinds();
    static readonly bool SupportsDepartures = ReadDepartures();

    static bool ReadDepartures()
    {
        using var stream = typeof(Relay).Assembly.GetManifestResourceStream("web/campaign.json");
        if (stream == null) return false;
        using var doc = JsonDocument.Parse(stream, JsonOptions);
        return doc.RootElement.TryGetProperty("departures", out var value) && value.ValueKind == JsonValueKind.True;
    }

    static HashSet<string> ReadKinds()
    {
        using var stream = typeof(Relay).Assembly.GetManifestResourceStream("web/roster.json");
        if (stream == null) return ["knight", "ranger", "mage"];
        using var roster = JsonDocument.Parse(stream, JsonOptions);
        var kinds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var value in roster.RootElement.GetProperty("selectable").EnumerateArray())
        {
            if (value.GetString() is not { Length: 4 } kind || !kinds.Add(kind))
                throw new InvalidDataException("Некорректный список героев.");
        }
        return kinds;
    }

    readonly Dictionary<string, Room> rooms = new();
    readonly Lock gate = new();

    sealed class Room(string code, Peer host)
    {
        public readonly string Code = code;
        public readonly Peer Host = host;
        public readonly List<Peer> Players = [];
        public bool Started;

        public void Broadcast(byte[] data, Peer? except = null)
        {
            foreach (var other in Players)
                if (other != except) other.Queue(data);
        }

        public void Roster() => Broadcast(Json(new
        {
            type = "room", code = Code, host = Host.Id,
            players = Players.Select(p => new { id = p.Id, name = p.Name, kind = p.Kind })
        }));
    }

    sealed class Peer(WebSocket socket)
    {
        public readonly string Id = Guid.NewGuid().ToString("N");
        public string Name = "", Kind = "";
        public Room? Room;
        public bool Dismissed;
        // The host can receive a burst of simultaneous commands from all seven guests.
        public readonly Channel<byte[]> Outgoing = Channel.CreateBounded<byte[]>(Capacity * 12);

        // A slow connection must not block other players or grow the send queue without bound.
        public void Queue(byte[] frame)
        {
            if (!Outgoing.Writer.TryWrite(frame)) socket.Abort();
        }
        public void Error(string message) => Queue(Json(new { type = "error", message }));
    }

    static byte[] Json<T>(T message) => JsonSerializer.SerializeToUtf8Bytes(message);

    public async Task Run(WebSocket socket, CancellationToken aborted, CancellationToken stopping)
    {
        using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(aborted, stopping);
        var peer = new Peer(socket);
        var sender = Send(socket, peer, lifetime.Token);
        var reader = Receive(socket, peer, lifetime.Token);
        await Task.WhenAny(reader, sender);
        lock (gate)
        {
            Remove(peer);
            peer.Outgoing.Writer.TryComplete();
        }
        // Allow both queued messages and the peer's close acknowledgement to arrive.
        // Cancelling a pending ReceiveAsync immediately can reset the whole socket.
        lifetime.CancelAfter(TimeSpan.FromSeconds(2));
        try { await Task.WhenAll(sender, reader); }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or IOException) { }
    }

    static async Task Send(WebSocket socket, Peer peer, CancellationToken token)
    {
        await foreach (var data in peer.Outgoing.Reader.ReadAllAsync(token))
            await socket.SendAsync(data.AsMemory(), WebSocketMessageType.Text, true, token);
        if (socket.State is WebSocketState.Open or WebSocketState.CloseReceived)
            await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "", token);
    }

    async Task Receive(WebSocket socket, Peer peer, CancellationToken token)
    {
        var buffer = new byte[MaxFrame];
        long window = Environment.TickCount64;
        int messages = 0;
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(TimeSpan.FromSeconds(30));
        try
        {
            while (!token.IsCancellationRequested)
            {
                int used = 0, fragments = 0;
                while (true)
                {
                    var part = await socket.ReceiveAsync(buffer.AsMemory(used), deadline.Token);
                    if (part.MessageType == WebSocketMessageType.Close) return;
                    if (part.MessageType != WebSocketMessageType.Text || ++fragments > 128)
                        throw new JsonException();
                    used += part.Count;
                    if (part.EndOfMessage) break;
                    if (used == MaxFrame) throw new JsonException();
                }
                var now = Environment.TickCount64;
                if (now - window >= 1000) { window = now; messages = 0; }
                if (++messages > 120)
                {
                    peer.Error("Слишком много сообщений. Войдите заново.");
                    return;
                }
                using var doc = JsonDocument.Parse(buffer.AsMemory(0, used), JsonOptions);
                lock (gate)
                {
                    if (peer.Dismissed || peer.Outgoing.Reader.Completion.IsCompleted) return;
                    if (used > 4096 && peer.Room?.Host != peer) throw new JsonException();
                    if (!Handle(peer, doc.RootElement, used)) return;
                    if (peer.Room != null) deadline.CancelAfter(Timeout.Infinite);
                }
            }
        }
        catch (JsonException)
        {
            peer.Error("Некорректное сообщение.");
        }
    }

    static string? Text(JsonElement obj, string key) =>
        obj.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    static bool IsKind(string? kind) => kind != null && Kinds.Contains(kind);

    // All membership mutations and broadcasts run under gate, without network awaits.
    bool Handle(Peer peer, JsonElement msg, int bytes)
    {
        if (msg.ValueKind != JsonValueKind.Object) throw new JsonException();
        var type = Text(msg, "type");
        if (type == "leave") return false;
        if (peer.Room is not { } room)
        {
            if (type is not ("create" or "join")) throw new JsonException();
            Enter(peer, msg, type == "create");
            return true;
        }

        switch (type)
        {
            case "pick" when !room.Started && IsKind(Text(msg, "kind")):
                peer.Kind = Text(msg, "kind")!;
                room.Roster();
                break;
            case "start" when room.Host == peer:
                room.Started = true;
                room.Broadcast(Json(new { type = "start" }));
                break;
            case "dismiss":
                if (!SupportsDepartures || !room.Started || room.Host != peer || bytes > MaxInput ||
                    Text(msg, "id") is not { Length: 32 } id ||
                    room.Players.Find(p => p != peer && p.Id == id) is not { } target)
                {
                    // A concurrent disconnect must not interrupt the host's game.
                    peer.Queue(Json(new { type = "error", action = "dismiss", message = "Нельзя исключить этого игрока." }));
                    break;
                }
                target.Dismissed = true;
                Remove(target);
                target.Queue(Json(new { type = "dismissed" }));
                target.Outgoing.Writer.TryComplete();
                break;
            case "state" when room.Started && room.Host == peer && bytes <= MaxState &&
                msg.TryGetProperty("state", out var state) && state.ValueKind == JsonValueKind.Object:
                // Preserve validated UTF-8 data without expanding Cyrillic to six-byte escape sequences.
                var frame = Encoding.UTF8.GetBytes("{\"type\":\"state\",\"state\":" + state.GetRawText() + "}");
                if (frame.Length <= MaxState) room.Broadcast(frame, peer);
                else peer.Error("Снимок боя слишком большой.");
                break;
            case "input" when room.Started && room.Host != peer && bytes <= MaxInput &&
                msg.TryGetProperty("input", out var input) && input.ValueKind == JsonValueKind.Object &&
                Text(input, "type") is { Length: > 0 and <= 32 }:
                room.Host.Queue(Json(new { type = "input", id = peer.Id, input }));
                break;
            default:
                peer.Error("Действие недоступно.");
                break;
        }
        return true;
    }

    void Enter(Peer peer, JsonElement msg, bool create)
    {
        var name = Text(msg, "name")?.Trim();
        var kind = Text(msg, "kind");
        if (name is not { Length: >= 1 and <= 24 } || name.Any(c => char.IsControl(c) ||
            char.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.Format))
        {
            peer.Error("Введите имя от 1 до 24 символов.");
            return;
        }
        if (!IsKind(kind))
        {
            peer.Error("Выберите защитника.");
            return;
        }

        Room room;
        if (create)
        {
            string code;
            do code = RandomNumberGenerator.GetString(Alphabet, 6);
            while (rooms.ContainsKey(code));
            rooms[code] = room = new Room(code, peer);
        }
        else
        {
            var code = Text(msg, "code")?.Trim().ToUpperInvariant();
            if (code is not { Length: 6 } || !rooms.TryGetValue(code, out var found))
            {
                peer.Error("Комната не найдена. Проверьте код.");
                return;
            }
            room = found;
            if (room.Started) { peer.Error("Игра уже началась."); return; }
            if (room.Players.Count >= Capacity) { peer.Error("В комнате уже восемь игроков."); return; }
        }

        peer.Name = name;
        peer.Kind = kind!;
        peer.Room = room;
        room.Players.Add(peer);
        peer.Queue(Json(new { type = "self", id = peer.Id }));
        room.Roster();
    }

    void Remove(Peer peer)
    {
        if (peer.Room is not { } room) return;
        peer.Room = null;
        room.Players.Remove(peer);
        if (room.Host != peer)
        {
            room.Roster();
            return;
        }
        rooms.Remove(room.Code);
        foreach (var other in room.Players)
        {
            other.Room = null;
            other.Queue(Json(new { type = "closed" }));
            other.Outgoing.Writer.TryComplete();
        }
        room.Players.Clear();
    }
}
