using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Asterwyld;

public sealed record MapProject(string Id, string Title, string Kind)
{
    public bool CanDownload => Kind == "adventure";
}
public sealed record FieldPreview(string[] Rows, int Goal, int Moves, int TrapCost, string? Description = null)
{
    public static FieldPreview From(AdventureMap map) =>
        new(map.Rows, map.Goal, map.Moves, map.TrapCost, map.Description);

    public AdventureMap ToMap(MapProject project, string version)
    {
        var map = new AdventureMap(1, project.Title, Rows, Goal, Moves, TrapCost)
            { Version = version, Description = Description };
        map.Validate();
        return map;
    }
}

public sealed record MapRelease(string Version, int Bytes, string Sha256, MapTrack? Track = null,
    FieldPreview? Preview = null, MapSummary? Brief = null)
{
    public string File(MapProject project) => $"{project.Id}/{Version}/" +
        (project.Kind == "adventure" ? "level.asterwyld" : "map.zip");

    public void Verify(byte[] data)
    {
        if (data.Length != Bytes ||
            !Convert.ToHexString(SHA256.HashData(data)).Equals(Sha256, StringComparison.OrdinalIgnoreCase))
            throw new RuleError("Файл не совпадает с опубликованной версией карты.");
    }

    public AdventureMap Read(MapProject project, byte[] data)
    {
        Verify(data);
        var map = AdventureMap.Parse(data);
        if (map.Version != Version || map.Title != project.Title || project.Kind != "adventure" ||
            map.Track != Track || (Track != null && Track.Project != project.Id))
            throw new RuleError("Название или версия карты не совпадают с каталогом.");
        if (Preview != null && (!map.Rows.SequenceEqual(Preview.Rows) || map.Goal != Preview.Goal ||
            map.Moves != Preview.Moves || map.TrapCost != Preview.TrapCost || map.Description != Preview.Description))
            throw new RuleError("Содержимое карты не совпадает с превью в каталоге.");
        return map;
    }
}

public static class MapReleases
{
    public static MapProject[] Search(IEnumerable<MapProject> catalog, string query, bool downloadableOnly)
    {
        static string Fold(string value) => value.ToLowerInvariant().Replace('ё','е');
        var terms = Fold(query).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        return catalog.Where(map =>
        {
            if (downloadableOnly && !map.CanDownload) return false;
            var name = Fold(map.Title + " " + map.Id);
            return terms.All(term => name.Contains(term, StringComparison.Ordinal));
        }).OrderByDescending(map => map.CanDownload).ToArray();
    }

    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase, AllowDuplicateProperties = false, MaxDepth = 5
    };
    private static readonly HttpClient Client = new()
    {
        Timeout = TimeSpan.FromSeconds(15), MaxResponseContentBufferSize = 256 * 1024,
        DefaultRequestHeaders = { { "User-Agent", "Asterwyld-Maps" } }
    };

    public static bool ValidId(string? id) => id != null && Regex.IsMatch(id, @"\A[A-Za-z0-9][A-Za-z0-9_-]{0,63}\z");

    public static MapProject[] Catalog(byte[] data)
    {
        var maps = JsonSerializer.Deserialize<MapProject[]>(data, Options);
        if (maps == null || maps.Any(m => m == null || !ValidId(m.Id) || m.Kind is not ("adventure" or "realtime") ||
            m.Title is not { Length: > 0 and <= 60 } || m.Title.Any(char.IsControl)) ||
            maps.Select(m => m.Id).Distinct(StringComparer.OrdinalIgnoreCase).Count() != maps.Length)
            throw new InvalidDataException();
        return maps;
    }

    public static MapRelease[] History(MapProject project, byte[] data)
    {
        var list = JsonSerializer.Deserialize<MapRelease[]>(data, Options);
        int limit = project.Kind == "adventure" ? AdventureMap.MaxBytes : 16 * 1024 * 1024;
        if (list == null || list.Length == 0 || list.Any(r => r == null || !AdventureMap.ValidVersion(r.Version) ||
            r.Bytes <= 0 || r.Bytes > limit || r.Sha256 is not { Length: 64 } || !r.Sha256.All(char.IsAsciiHexDigit) ||
            (r.Track != null && (!project.CanDownload || !r.Track.Valid() || r.Track.Project != project.Id))) ||
            list.Select(r => r.Version).Distinct().Count() != list.Length)
            throw new InvalidDataException();
        foreach (var release in list)
        {
            if (release.Preview != null)
            {
                if (!project.CanDownload) throw new InvalidDataException();
                release.Preview.ToMap(project,release.Version);
            }
            if (release.Brief is { } brief && (project.CanDownload ||
                new[] { brief.Description, brief.Objective, brief.Rules }.Any(text =>
                    string.IsNullOrWhiteSpace(text) || text.Length > 480 ||
                    Regex.IsMatch(text, @"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]"))))
                throw new InvalidDataException();
        }
        return list.OrderByDescending(r => Versions.Stable(r.Version)).ToArray();
    }

    // All reads for a selection use one Git commit, even if main advances in the meantime.
    public static async Task<(string Commit, MapProject[] Maps)> Open(CancellationToken token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "https://api.github.com/repos/Malfrom/Asterwyld/commits/main");
        request.Headers.Accept.ParseAdd("application/vnd.github.sha");
        using var response = await Client.SendAsync(request, token);
        response.EnsureSuccessStatusCode();
        var commit = (await response.Content.ReadAsStringAsync(token)).Trim();
        return (commit, Catalog(await Get(commit, "catalog.json", token)));
    }

    private static Task<byte[]> Get(string commit, string path, CancellationToken token)
    {
        if (commit.Length != 40 || !commit.All(char.IsAsciiHexDigit)) throw new InvalidDataException();
        return Client.GetByteArrayAsync($"https://raw.githubusercontent.com/Malfrom/Asterwyld/{commit}/Maps/{path}", token);
    }

    public static async Task<MapRelease[]> Find(string commit, MapProject project, CancellationToken token)
    {
        if (!ValidId(project.Id)) throw new InvalidDataException();
        return History(project, await Get(commit, $"{project.Id}/versions.json", token));
    }

    private static async Task<AdventureMap> ReadLevel(string commit, MapProject project, MapRelease release, CancellationToken token)
    {
        if (!ValidId(project.Id) || !AdventureMap.ValidVersion(release.Version) || project.Kind != "adventure")
            throw new InvalidDataException();
        return release.Read(project, await Get(commit, release.File(project), token));
    }

    public static async Task<MapUpdate?> CheckUpdate(string commit, MapProject project, MapGroup installed, CancellationToken token)
    {
        var history = await Find(commit,project,token);
        return await MapUpdate.Match(commit,project,installed,history,
            baseline => ReadLevel(commit,project,baseline,token));
    }

    public static async Task<AdventureMap> Download(string commit, MapProject project, MapRelease release, CancellationToken token)
    {
        var map = await ReadLevel(commit,project,release,token);
        if (map.Track == null) return map;
        var url = $"https://raw.githubusercontent.com/Malfrom/Asterwyld/{commit}/Maps/{project.Id}/{release.Version}/{MapTrack.FileName}";
        using var response = await Client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, token);
        response.EnsureSuccessStatusCode();
        if (response.Content.Headers.ContentLength is long length && length != map.Track.Bytes)
            throw new InvalidDataException("Неверный размер музыки.");
        await using var input = await response.Content.ReadAsStreamAsync(token);
        var data = new byte[map.Track.Bytes];
        await input.ReadExactlyAsync(data, token);
        if (await input.ReadAsync(new byte[1], token) != 0) throw new InvalidDataException();
        map.Track.Verify(data);
        return map with { AudioData = data };
    }

    // A peer can only refer to the exact map and soundtrack in the platform's public catalog.
    public static async Task<byte[]> GuestTrack(AdventureMap map, CancellationToken token)
    {
        var track = map.Track ?? throw new InvalidDataException();
        var (commit, projects) = await Open(token);
        var project = projects.SingleOrDefault(p => p.Id == track.Project && p.CanDownload && p.Title == map.Title)
            ?? throw new RuleError("Карта с музыкой ещё не опубликована.");
        var release = (await Find(commit, project, token)).SingleOrDefault(r => r.Version == map.Version && r.Track == track)
            ?? throw new RuleError("Музыка этой версии не найдена в каталоге.");
        var published = await Download(commit, project, release, token);
        if (!MapTransfer.Encode(map).SequenceEqual(MapTransfer.Encode(published))) throw new InvalidDataException();
        return published.AudioData!;
    }
}
