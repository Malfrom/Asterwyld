using System.Buffers;
using System.Buffers.Binary;
using System.Diagnostics.CodeAnalysis;
using System.IO.Compression;
using System.Text;
using System.Text.Json;

namespace Asterwyld;

// One ordered stream per authenticated sender. The EOS socket identifies the room.
internal sealed class RealtimeWire
{
    private const int Input = 1, State = 2, CompressedState = 3;
    private const int Header = 20, Chunk = 1100 - Header;
    private const int MaxInput = 512, MaxState = 64 * 1024;
    private static readonly UTF8Encoding Utf8 = new(false, true);

    private byte[]? pending;
    private int revision, sequence, kind, used;
    private long window;
    private int messages;

    internal static bool Active([NotNullWhen(true)] Board? board) =>
        board is { Game: "bastion", Phase: "play", Revision: > 0 };

    // Roster changes advance the lobby revision without starting a new battle.
    internal static int Match(Board board) => board.Lineup?.Revision ?? board.Revision;

    internal static byte[][] Encode(string json, bool host, int revision, int sequence)
    {
        int limit = host ? MaxState : MaxInput;
        if (revision <= 0 || sequence <= 0 || string.IsNullOrEmpty(json) || json.Length > limit) return [];
        byte[] raw;
        try
        {
            if (Utf8.GetByteCount(json) > limit) return [];
            raw = Utf8.GetBytes(json);
        }
        catch (EncoderFallbackException) { return []; }
        if (!IsObject(raw)) return [];

        int kind = host ? State : Input;
        ReadOnlySpan<byte> data = raw;
        if (host && raw.Length > 128)
        {
            var compressed = new byte[raw.Length];
            if (BrotliEncoder.TryCompress(raw, compressed, out int size, quality: 1, window: 16) && size < raw.Length)
            {
                kind = CompressedState;
                data = compressed.AsSpan(0, size);
            }
        }
        var frames = new byte[(data.Length + Chunk - 1) / Chunk][];
        for (int offset = 0; offset < data.Length; offset += Chunk)
        {
            int count = Math.Min(Chunk, data.Length - offset);
            var frame = frames[offset / Chunk] = new byte[Header + count];
            BinaryPrimitives.WriteInt32LittleEndian(frame, kind);
            BinaryPrimitives.WriteInt32LittleEndian(frame.AsSpan(4), revision);
            BinaryPrimitives.WriteInt32LittleEndian(frame.AsSpan(8), sequence);
            BinaryPrimitives.WriteInt32LittleEndian(frame.AsSpan(12), data.Length);
            BinaryPrimitives.WriteInt32LittleEndian(frame.AsSpan(16), offset);
            data.Slice(offset, count).CopyTo(frame.AsSpan(Header));
        }
        return frames;
    }

    internal string? Read(ReadOnlySpan<byte> frame, bool fromHost, int match)
    {
        if (frame.Length is <= Header or > Header + Chunk || match <= 0) return null;
        int type = BinaryPrimitives.ReadInt32LittleEndian(frame);
        int id = BinaryPrimitives.ReadInt32LittleEndian(frame[8..]);
        int total = BinaryPrimitives.ReadInt32LittleEndian(frame[12..]);
        int offset = BinaryPrimitives.ReadInt32LittleEndian(frame[16..]);
        if (BinaryPrimitives.ReadInt32LittleEndian(frame[4..]) != match || id <= 0 ||
            (fromHost ? type is not (State or CompressedState) : type != Input) ||
            total <= 0 || total > (fromHost ? MaxState : MaxInput) || offset < 0 || offset >= total ||
            frame.Length - Header != Math.Min(Chunk, total - offset)) return null;

        if (offset == 0)
        {
            if (match == revision && id <= sequence) return null;
            long now = Environment.TickCount64;
            if (now - window >= 1000) { window = now; messages = 0; }
            if (messages >= 90) return null;
            messages++;
            revision = match;
            sequence = id;
            kind = type;
            used = 0;
            pending = new byte[total];
        }
        if (pending == null || revision != match || id != sequence || type != kind ||
            pending.Length != total || used != offset) return null;
        frame[Header..].CopyTo(pending.AsSpan(used));
        used += frame.Length - Header;
        if (used != total) return null;
        var complete = pending;
        pending = null;
        if (kind != CompressedState) return Decode(complete);

        // Never allocate from the sender's claimed decompressed size.
        var expanded = ArrayPool<byte>.Shared.Rent(MaxState);
        try
        {
            using var decoder = new BrotliDecoder();
            var status = decoder.Decompress(complete, expanded.AsSpan(0, MaxState), out int read, out int written);
            return status == OperationStatus.Done && read == total ? Decode(expanded.AsSpan(0, written)) : null;
        }
        finally { ArrayPool<byte>.Shared.Return(expanded); }
    }

    private static string? Decode(ReadOnlySpan<byte> bytes)
    {
        if (!IsObject(bytes)) return null;
        try { return Utf8.GetString(bytes); }
        catch (DecoderFallbackException) { return null; }
    }

    private static bool IsObject(ReadOnlySpan<byte> bytes)
    {
        try
        {
            var reader = new Utf8JsonReader(bytes, new JsonReaderOptions { MaxDepth = 32 });
            if (!reader.Read() || reader.TokenType != JsonTokenType.StartObject) return false;
            // Escaped lone surrogates pass structural parsing but fail during WebView serialization.
            while (reader.Read())
                if (reader.ValueIsEscaped) _ = reader.GetString();
            return true;
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException) { return false; }
    }
}
