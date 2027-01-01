using System.Security.Cryptography;
using System.Text.Json.Serialization;

namespace Asterwyld;

// The author converts once. A client only plays the fixed PCM format, never a remote codec or path.
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MapTrack(
    [property:JsonPropertyName("project")] string Project,
    [property:JsonPropertyName("bytes")] int Bytes,
    [property:JsonPropertyName("sha256")] string Sha256)
{
    public const string FileName = "music.wav";
    public const int HeaderSize = 44, MaxBytes = 24 * 1024 * 1024, SampleRate = 32000;
    public bool Valid() => MapReleases.ValidId(Project) && Bytes is >= HeaderSize + 4 and <= MaxBytes &&
        Bytes % 4 == 0 && Sha256 is { Length: 64 } && Sha256.All(char.IsAsciiHexDigit);

    private static byte[] Header(int size)
    {
        using var stream = new MemoryStream(HeaderSize);
        using var writer = new BinaryWriter(stream);
        writer.Write("RIFF"u8);
        writer.Write(size - 8);
        writer.Write("WAVEfmt "u8);
        writer.Write(16);
        writer.Write((short)1);
        writer.Write((short)2);
        writer.Write(SampleRate);
        writer.Write(SampleRate * 4);
        writer.Write((short)4);
        writer.Write((short)16);
        writer.Write("data"u8);
        writer.Write(size - HeaderSize);
        return stream.ToArray();
    }

    public static byte[] Wave(ReadOnlySpan<byte> pcm)
    {
        if (pcm.Length is 0 or > MaxBytes - HeaderSize || pcm.Length % 4 != 0)
            throw new RuleError("Нужна непустая дорожка до 24 МиБ после преобразования.");
        var result = new byte[pcm.Length + HeaderSize];
        Header(result.Length).CopyTo(result, 0);
        pcm.CopyTo(result.AsSpan(HeaderSize));
        return result;
    }

    public static MapTrack Describe(string project, byte[] data)
    {
        var track = new MapTrack(project, data.Length, Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant());
        track.Verify(data);
        return track;
    }

    public void Verify(byte[]? data)
    {
        if (!Valid() || data?.Length != Bytes || !data.AsSpan(0,HeaderSize).SequenceEqual(Header(Bytes)) ||
            !Convert.ToHexString(SHA256.HashData(data)).Equals(Sha256,StringComparison.OrdinalIgnoreCase))
            throw new RuleError("Музыка отсутствует или не соответствует версии карты.");
    }
}
