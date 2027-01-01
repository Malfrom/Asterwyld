using System.Security.Cryptography;
using System.Text.Json;

namespace Asterwyld;

public sealed record MapEntry(string Id, AdventureMap Map, string DirectoryPath);

public sealed class MapLibrary(string root)
{
    private const string Level = "level.asterwyld", Manifest = "manifest.json";
    private readonly string folder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));

    private static string Digest(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes));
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

    private static byte[] ReadFile(string path)
    {
        if ((File.GetAttributes(path) & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0)
            throw Changed();
        using var stream = File.OpenRead(path);
        if (stream.Length is <= 0 or > AdventureMap.MaxBytes) throw Changed();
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
            return new(id, map, path);
        }
        catch (RuleError) { throw Changed(); }
    }

    public void EnsureDirectory() => CheckDirectory(new(folder), create: true);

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
        return entries.OrderBy(e => e.Map.Title)
            .ThenByDescending(e => Versions.Stable(e.Map.Version))
            .ThenBy(e => e.Id, StringComparer.Ordinal).ToArray();
    }

    public MapEntry Import(AdventureMap map)
    {
        var bytes = MapTransfer.Encode(map);
        string id = Digest(bytes), path = Path.Combine(folder, id);
        EnsureDirectory();
        if (Directory.Exists(path)) return ReadEntry(id);

        // Publish both files together. Never overwrite or recursively clean up an existing folder.
        var staging = Directory.CreateDirectory(Path.Combine(folder, ".import-" + Guid.NewGuid().ToString("N")));
        CheckDirectory(staging);
        static void WriteNew(string path, byte[] data)
        {
            using var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            stream.Write(data);
        }
        WriteNew(Path.Combine(staging.FullName, Level), bytes);
        WriteNew(Path.Combine(staging.FullName, Manifest), Metadata(id));
        Directory.Move(staging.FullName, path);
        return ReadEntry(id);
    }

    public void Delete(MapEntry entry, Action<string> recycle)
    {
        // Derive the target ourselves. A stale selection must still match the on-disk map.
        var current = ReadEntry(entry.Id);
        if (entry.DirectoryPath != current.DirectoryPath) throw Changed();
        try { if (Digest(MapTransfer.Encode(entry.Map)) != current.Id) throw Changed(); }
        catch (RuleError) { throw Changed(); }
        var files = new DirectoryInfo(current.DirectoryPath).GetFileSystemInfos();
        if (files.Length != 2 || !files.Any(f => f.Name == Level) || !files.Any(f => f.Name == Manifest) ||
            files.Any(f => (f.Attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0))
            throw Changed();
        recycle(current.DirectoryPath);
    }
}
