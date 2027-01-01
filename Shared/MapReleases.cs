using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Asterwyld;

public sealed record MapProject(string Id, string Title, string Kind)
{
    public bool CanDownload => Kind == "adventure";
}
public sealed record MapRelease(string Version, int Bytes, string Sha256)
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
        if (map.Version != Version || map.Title != project.Title || project.Kind != "adventure")
            throw new RuleError("Название или версия карты не совпадают с каталогом.");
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

    private static bool ValidId(string? id) => id != null && Regex.IsMatch(id, @"\A[A-Za-z0-9][A-Za-z0-9_-]{0,63}\z");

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
            r.Bytes <= 0 || r.Bytes > limit || r.Sha256 is not { Length: 64 } || !r.Sha256.All(char.IsAsciiHexDigit)) ||
            list.Select(r => r.Version).Distinct().Count() != list.Length)
            throw new InvalidDataException();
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

    public static async Task<AdventureMap> Download(string commit, MapProject project, MapRelease release, CancellationToken token)
    {
        if (!ValidId(project.Id) || !AdventureMap.ValidVersion(release.Version) || project.Kind != "adventure")
            throw new InvalidDataException();
        return release.Read(project, await Get(commit, release.File(project), token));
    }
}
