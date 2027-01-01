using Asterwyld;

internal static class MapLibraryTests
{
    private static void Check(bool success, string label)
    {
        if (!success) throw new Exception(label);
        Console.WriteLine("OK library " + label);
    }

    private static void Reject(Action action, string label)
    {
        try { action(); }
        catch (Exception e) when (e is IOException or InvalidDataException) { Check(true, label); return; }
        throw new Exception(label);
    }

    public static void Run()
    {
        var temp = Directory.CreateTempSubdirectory("Asterwyld-");
        try
        {
            string root = Path.Combine(temp.FullName, "data", "maps");
            var library = new MapLibrary(root);
            Check(library.List().Count == 0, "new library");
            var map = new AdventureMap(1, "../Шахта", ["S*E", "...", "..."], 1, 5, 0);
            var original = Path.Combine(temp.FullName, "source.asterwyld");
            File.WriteAllBytes(original, MapTransfer.Encode(map));
            var entry = library.Import(map);
            var copy = library.Import(AdventureMap.Parse(File.ReadAllBytes(original)));
            map.Rows[0] = "###";
            Check(copy.Id == entry.Id && library.List().Count == 1 && entry.Map.Rows[0] == "S*E" &&
                Path.GetDirectoryName(entry.DirectoryPath) == root, "duplicate, path-like title and independent copy");
            var variant = library.Import(entry.Map with { Moves = 6 });
            Check(variant.Id != entry.Id && new MapLibrary(root).List().Count == 2, "same title survives reopen");

            static void Forbidden(string path) => throw new Exception("Unexpected recycle: " + path);
            Reject(() => library.Delete(entry with { Id = "../source" }, Forbidden), "traversal");
            Reject(() => library.Delete(entry with { DirectoryPath = temp.FullName }, Forbidden), "forged path");
            Reject(() => library.Delete(entry with { Map = variant.Map }, Forbidden), "stale selection");
            var extra = Path.Combine(entry.DirectoryPath, "notes.txt");
            File.WriteAllText(extra, "keep");
            Reject(() => library.Delete(entry, Forbidden), "unrelated file");
            Check(File.ReadAllText(extra) == "keep", "preserve notes");
            File.Delete(extra);
            Directory.CreateDirectory(extra);
            Reject(() => library.Delete(entry, Forbidden), "unrelated subdirectory");
            Directory.Delete(extra);

            foreach (var name in new[] { "level.asterwyld", "manifest.json" })
            {
                var path = Path.Combine(entry.DirectoryPath, name);
                var saved = File.ReadAllBytes(path);
                File.AppendAllText(path, " ");
                Reject(() => library.Delete(entry, Forbidden), "changed " + name);
                Reject(() => library.Import(entry.Map), "never overwrite " + name);
                Check(library.List().Single().Id == variant.Id, "isolate damaged entry");
                File.WriteAllBytes(path, saved);
            }

            string alias = Path.Combine(temp.FullName, "alias");
            try { Directory.CreateSymbolicLink(alias, root); }
            catch (Exception e) when (e is UnauthorizedAccessException or IOException or PlatformNotSupportedException)
            {
                Console.WriteLine("SKIP library symlink creation unavailable");
            }
            if (Directory.Exists(alias))
            {
                var linked = new MapLibrary(alias);
                Reject(() => linked.Delete(entry with { DirectoryPath = Path.Combine(alias, entry.Id) }, Forbidden),
                    "linked library");
                Directory.Delete(alias);
            }

            Reject(() => library.Delete(entry, _ => throw new IOException("cancelled")), "propagate recycle failure");
            Check(library.List().Count == 2, "cancelled deletion preserves both maps");
            var bin = Path.Combine(temp.FullName, "bin");
            library.Delete(entry, path => Directory.Move(path, bin));
            Check(File.Exists(Path.Combine(bin, "manifest.json")) && File.Exists(Path.Combine(bin, "level.asterwyld")) &&
                !Directory.Exists(entry.DirectoryPath) && library.List().Single().Id == variant.Id &&
                File.ReadAllBytes(original).SequenceEqual(MapTransfer.Encode(entry.Map)), "recycle one complete copy only");
            Reject(() => library.Delete(entry, Forbidden), "already removed");
        }
        finally { temp.Delete(recursive: true); }
    }
}
