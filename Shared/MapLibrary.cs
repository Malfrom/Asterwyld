using System.Security.Cryptography;
using System.Text.Json;

namespace Asterwyld;

public sealed record MapEntry(string Id, AdventureMap Map, string DirectoryPath);

public sealed record MapGroup(string Title, IReadOnlyList<MapEntry> Revisions)
{
    public MapEntry Select(string? id) => Revisions.FirstOrDefault(e => e.Id == id) ?? Revisions[0];
}

public sealed class MapLibrary(string root)
{
    private const string Level = "level.asterwyld", Manifest = "manifest.json";
    private readonly string folder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));

    private static string Digest(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes));
    internal static string ContentId(AdventureMap map) => Digest(MapTransfer.Encode(map));
    private static byte[] Metadata(string id) => JsonSerializer.SerializeToUtf8Bytes(
        new { library = "Asterwyld", version = 1, file = Level, sha256 = id });

    private static InvalidDataException Changed() =>
        new("Папка карты изменилась или повреждена. Проверьте её содержимое. Файлы оставлены на месте.");

    // Check ancestors before creating a missing library or following any child path.
    private static void CheckDirectory(DirectoryInfo directory, bool create = false)
    {
        if (directory.Parent is { } parent) CheckDirectory(parent, create);
        if (create && !directory.Exists && directory.LinkTarget == null) directory.Create();
        var attributes = File.GetAttributes(directory.FullName);
        if ((attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != FileAttributes.Directory)
            throw Changed();
    }

    private static byte[] ReadFile(string path, int limit = AdventureMap.MaxBytes)
    {
        if ((File.GetAttributes(path) & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0)
            throw Changed();
        using var stream = File.OpenRead(path);
        if (stream.Length <= 0 || stream.Length > limit) throw Changed();
        byte[] bytes = new byte[(int)stream.Length];
        stream.ReadExactly(bytes);
        return bytes;
    }

    private MapEntry ReadEntry(string id)
    {
        if (id is not { Length: 64 } || !id.All(char.IsAsciiHexDigitUpper)) throw Changed();
        string path = Path.Combine(folder, id);
        CheckDirectory(new(path));
        if (!ReadFile(Path.Combine(path, Manifest)).AsSpan().SequenceEqual(Metadata(id))) throw Changed();
        var bytes = ReadFile(Path.Combine(path, Level));
        if (Digest(bytes) != id) throw Changed();
        try
        {
            var map = AdventureMap.Parse(bytes);
            if (!MapTransfer.Encode(map).AsSpan().SequenceEqual(bytes)) throw Changed();
            if (map.Track != null)
            {
                var song = new FileInfo(Path.Combine(path,MapTrack.FileName));
                if (!song.Exists || song.Attributes.HasFlag(FileAttributes.ReparsePoint) || song.Length != map.Track.Bytes)
                    throw Changed();
            }
            return new(id, map, path);
        }
        catch (RuleError) { throw Changed(); }
    }

    public void EnsureDirectory() => CheckDirectory(new(folder), create: true);

    private string BattlePath(MapRelease release)
    {
        if (!AdventureMap.ValidVersion(release.Version) || release.Bytes is <= 0 or > 16777216)
            throw Changed();
        EnsureDirectory();
        return Path.Combine(folder,$"StarfallBastion-{release.Version}.zip");
    }

    public bool HasBattle(MapRelease release)
    {
        try
        {
            var file = new FileInfo(BattlePath(release));
            if (!file.Exists || file.Length != release.Bytes || file.Attributes.HasFlag(FileAttributes.ReparsePoint))
                return false;
            using var stream = file.OpenRead();
            return stream.Length == release.Bytes &&
                Convert.ToHexString(SHA256.HashData(stream)).Equals(release.Sha256,StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException)
        { return false; }
    }

    public byte[] ReadBattle(MapRelease release)
    {
        var bytes = ReadFile(BattlePath(release),release.Bytes);
        release.Verify(bytes);
        return bytes;
    }

    public void InstallBattle(MapRelease release, byte[] bytes)
    {
        release.Verify(bytes);
        var path = BattlePath(release);
        var target = new FileInfo(path);
        if (target.LinkTarget != null || (target.Exists && target.Attributes.HasFlag(FileAttributes.ReparsePoint)))
            throw Changed();
        if (HasBattle(release)) return;
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".part";
        var stream = new FileStream(temp,FileMode.CreateNew,FileAccess.Write);
        try
        {
            using (stream) stream.Write(bytes);
            if (target.Exists)
                File.Replace(temp,path,path + ".damaged-" + Guid.NewGuid().ToString("N"));
            else
                File.Move(temp,path);
        }
        finally { File.Delete(temp); }
    }

    public void DeleteBattle(MapRelease release, Action<string> recycle)
    {
        ReadBattle(release);
        recycle(BattlePath(release));
    }

    public static byte[] ReadTrack(string directory, MapTrack track)
    {
        CheckDirectory(new(directory));
        var bytes = ReadFile(Path.Combine(directory,MapTrack.FileName),MapTrack.MaxBytes);
        track.Verify(bytes);
        return bytes;
    }

    // Load only the chosen revision. Listing a large library should not load every audio file.
    public byte[]? LoadTrack(AdventureMap map)
    {
        if (map.Track == null) return null;
        var id = ContentId(map);
        if (!Directory.Exists(Path.Combine(folder,id))) return null;
        return ReadTrack(ReadEntry(id).DirectoryPath,map.Track);
    }

    public IReadOnlyList<MapEntry> List()
    {
        EnsureDirectory();
        var entries = new List<MapEntry>();
        foreach (var path in Directory.EnumerateDirectories(folder))
        {
            try { entries.Add(ReadEntry(Path.GetFileName(path))); }
            // A damaged or unrelated directory must not hide the rest of the library.
            catch (Exception e) when (e is IOException or InvalidDataException or UnauthorizedAccessException) { }
        }
        return entries.OrderBy(e => e.Map.Title, StringComparer.OrdinalIgnoreCase)
            .ThenByDescending(e => Versions.Stable(e.Map.Version))
            .ThenBy(e => e.Id, StringComparer.Ordinal).ToArray();
    }

    // Older maps have no project ID. Group by title and preserve List's numeric version order.
    public IReadOnlyList<MapGroup> Groups() => List()
        .GroupBy(e => e.Map.Title, StringComparer.OrdinalIgnoreCase)
        .Select(group => new MapGroup(group.Key, group.ToArray())).ToArray();

    public MapEntry Import(AdventureMap map)
    {
        var bytes = MapTransfer.Encode(map);
        map.Track?.Verify(map.AudioData);
        string id = Digest(bytes), path = Path.Combine(folder, id);
        EnsureDirectory();
        if (Directory.Exists(path))
        {
            var old = ReadEntry(id);
            if (map.Track != null) ReadTrack(old.DirectoryPath,map.Track);
            return old;
        }

        WritePackage(path,bytes,map.Track == null ? null : map.AudioData,Metadata(id));
        return ReadEntry(id);
    }

    public string ExportWithTrack(AdventureMap map, string destination)
    {
        var bytes = MapTransfer.Encode(map);
        if (map.Track == null) throw new RuleError("У карты нет отдельной дорожки.");
        var song = LoadTrack(map) ?? throw Changed();
        var path = Path.Combine(Path.GetFullPath(destination),$"{map.Track.Project}-{map.Version}");
        if (path.StartsWith(folder + Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
            throw new RuleError("Выберите папку за пределами библиотеки.");
        if (Directory.Exists(path)) throw new RuleError("Папка этой версии уже существует. Выберите другую папку.");
        CheckDirectory(new(destination));
        WritePackage(path,bytes,song,null);
        return path;
    }

    private static void WritePackage(string path, byte[] bytes, byte[]? song, byte[]? manifest)
    {
        // Publish the revision as a unit, including its optional soundtrack.
        var staging = Directory.CreateDirectory(Path.Combine(Path.GetDirectoryName(path)!, ".import-" + Guid.NewGuid().ToString("N")));
        CheckDirectory(staging);
        var created = new List<string>();
        void WritePart(string name, byte[] content)
        {
            var part = Path.Combine(staging.FullName,name);
            using var stream = new FileStream(part, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            created.Add(part);
            stream.Write(content);
        }
        try
        {
            WritePart(Level,bytes);
            if (song != null) WritePart(MapTrack.FileName,song);
            if (manifest != null) WritePart(Manifest,manifest);
            Directory.Move(staging.FullName,path);
        }
        catch
        {
            CheckDirectory(new(staging.FullName));
            foreach (var file in created) File.Delete(file);
            Directory.Delete(staging.FullName);
            throw;
        }
    }

    public void Delete(MapEntry entry, Action<string> recycle)
    {
        // Derive the target ourselves. A stale selection must still match the on-disk map.
        var current = ReadEntry(entry.Id);
        if (entry.DirectoryPath != current.DirectoryPath) throw Changed();
        try { if (Digest(MapTransfer.Encode(entry.Map)) != current.Id) throw Changed(); }
        catch (RuleError) { throw Changed(); }
        if (current.Map.Track is { } track)
        {
            try { ReadTrack(current.DirectoryPath,track); }
            catch (RuleError) { throw Changed(); }
        }
        var files = new DirectoryInfo(current.DirectoryPath).GetFileSystemInfos();
        if (files.Length != (current.Map.Track == null ? 2 : 3) ||
            (current.Map.Track != null && !files.Any(f => f.Name == MapTrack.FileName)) ||
            !files.Any(f => f.Name == Level) || !files.Any(f => f.Name == Manifest) ||
            files.Any(f => (f.Attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0))
            throw Changed();
        recycle(current.DirectoryPath);
    }
}
