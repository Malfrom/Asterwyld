using System.Security.Cryptography;
using System.Text.Json;

namespace Asterwyld;

public record MapOffer(string Title, int Bytes, string Digest, string? Version = null, int MusicBytes = 0);

public sealed class MapTransfer(Func<AdventureMap,Task<byte[]>>? loadTrack = null)
{
    private static readonly JsonSerializerOptions Format = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private AdventureMap? saved;
    private MapOffer? accepted;
    private readonly SemaphoreSlim access = new(1,1);

    public static byte[] Encode(AdventureMap map)
    {
        map.Validate();
        return JsonSerializer.SerializeToUtf8Bytes(map, Format);
    }

    private static MapOffer Describe(AdventureMap map)
    {
        var bytes = Encode(map);
        return new(map.Title, bytes.Length, Convert.ToHexString(SHA256.HashData(bytes)), map.Version, map.Track?.Bytes ?? 0);
    }

    // Before approval only a bounded description is sent. No file paths travel over the network.
    public static Board ForPeer(Board board, string? approved = null)
    {
        if (board.Map == null) return board;
        var offer = Describe(board.Map);
        return board with { Map = approved == offer.Digest ? board.Map : null, Offer = offer };
    }

    public async Task<Board> Resolve(Board board, Func<MapOffer,bool> confirm, Func<Command, Task<Board?>> send)
    {
        if (board.Map != null) throw new InvalidDataException();
        if (board.Game != "adventure")
        {
            if (board.Offer != null) throw new InvalidDataException();
            AdventureMap.ValidateBoard(board);
            return board;
        }
        await access.WaitAsync();
        try
        {
            if (board.Offer is not { Title.Length: >= 1 and <= 60, Bytes: > 0 and <= AdventureMap.MaxBytes,
                Digest.Length: 64 } offer || !offer.Digest.All(char.IsAsciiHexDigit) ||
                offer.MusicBytes is < 0 or > MapTrack.MaxBytes ||
                (offer.Version != null && !AdventureMap.ValidVersion(offer.Version)) ||
                offer.Title.Any(c => char.IsControl(c) || char.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.Format))
                throw new InvalidDataException();
            if (accepted != offer)
            {
                if (!confirm(offer)) throw new RuleError("Загрузка отменена. Вы вышли из комнаты.", 403);
                var download = await send(new Command("poll", board.Revision, AcceptMap: offer.Digest));
                if (download?.Map == null || download.Offer != offer || download.Code != board.Code ||
                    download.Game != "adventure") throw new InvalidDataException();
                AdventureMap.ValidateBoard(download);
                if (Describe(download.Map) != offer) throw new InvalidDataException();
                var level = download.Map;
                if (level.Track is { } track)
                {
                    if (loadTrack == null) throw new InvalidDataException("Нет загрузчика музыки.");
                    var data = await loadTrack(level);
                    track.Verify(data);
                    level = level with { AudioData = data };
                }
                saved = level;
                accepted = offer;
                board = download;
            }
            board = board with { Map = saved, Offer = null };
            AdventureMap.ValidateBoard(board);
            return board;
        }
        finally { access.Release(); }
    }
}
