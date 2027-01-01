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
        string catalog = Path.Combine(AppContext.BaseDirectory, "Maps");
        var projects = MapReleases.Catalog(File.ReadAllBytes(Path.Combine(catalog, "catalog.json")));
        MapProject[] search = [new("IcePass","Ледяной перевал","adventure"),
            new("Green","Зелёный лес","adventure"), new("Castle","Замок","realtime")];
        Check(MapReleases.Search(search, "  ПЕРЕВ  лед ", false).Single() == search[0], "search title by fragments");
        Check(MapReleases.Search(search, "icePass", false).Single() == search[0], "search by id");
        Check(MapReleases.Search(search, "зелен", false).Single() == search[1], "search without diaeresis");
        Check(MapReleases.Search(search, "", true).Length == 2 && MapReleases.Search(search, "замок", true).Length == 0,
            "search downloadable maps only");
        Check(MapReleases.Search(search, "  ", false).Length == 3 && MapReleases.Search(search, "[.*", false).Length == 0,
            "search empty and literal");
        foreach (var project in projects)
        {
            var history = MapReleases.History(project, File.ReadAllBytes(Path.Combine(catalog, project.Id, "versions.json")));
            foreach (var revision in history)
            {
                var payload = File.ReadAllBytes(Path.Combine(catalog, revision.File(project)));
                revision.Verify(payload);
                if (project.Kind == "adventure")
                {
                    Check(revision.Read(project, payload).Version == revision.Version, "Git version and title match");
                    try { (revision with { Version = "99.99.99" }).Read(project, payload); throw new Exception("version mismatch"); }
                    catch (RuleError) { Check(true, "Git version mismatch rejected"); }
                }
                else
                {
                    using var archive = new System.IO.Compression.ZipArchive(new MemoryStream(payload));
                    using var document = System.Text.Json.JsonDocument.Parse(archive.GetEntry("scenario.json")!.Open());
                    Check(document.RootElement.GetProperty("version").GetString() == revision.Version &&
                        document.RootElement.GetProperty("title").GetString() == project.Title, "Git realtime version and title match");
                    if (project.Id == "StarfallBastion" && revision.Version is "0.3.0" or "0.4.0" or "0.5.0" or "0.5.1" or "0.5.2")
                    {
                        using var roster = System.Text.Json.JsonDocument.Parse(archive.GetEntry("roster.json")!.Open());
                        var heroes = roster.RootElement.GetProperty("heroes");
                        Check(document.RootElement.GetProperty("siege").GetBoolean() &&
                            archive.GetEntry("goods.json") != null && archive.GetEntry("campaign.json") != null &&
                            roster.RootElement.GetProperty("selectable").EnumerateArray().Select(v => v.GetString()).SequenceEqual(Catalog.Heroes) &&
                            Catalog.Heroes.All(kind => heroes.GetProperty(kind).GetProperty("name").GetString()?.Length > 0 &&
                                heroes.GetProperty(kind).GetProperty("description").GetString()?.Length > 0),
                            "siege map matches network roster and picker");
                    }
                    if (project.Id == "StarfallBastion" && revision.Version is "0.1.0" or "0.2.0")
                        Check(new[] { "knight", "ranger", "mage" }.All(kind =>
                            document.RootElement.GetProperty("heroes").TryGetProperty(kind, out _)), "archived heroes");
                }
                payload[0] ^= 1;
                try { revision.Verify(payload); throw new Exception("accepted tampered map"); }
                catch (RuleError) { Check(true, "Git content mismatch rejected"); }
            }
        }
        Reject(() => MapReleases.Catalog("""[{"id":"../x","kind":"adventure","title":"A"}]"""u8.ToArray()), "Git path traversal");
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

            var releases = new MapLibrary(Path.Combine(temp.FullName, "releases"));
            var old = releases.Import(entry.Map with { Version = "1.2.0" });
            var latest = releases.Import(entry.Map with { Version = "1.10.0" });
            Check(releases.List().Select(x => x.Map.Version).SequenceEqual(["1.10.0","1.2.0"]),
                "Git map releases coexist in numeric order");
            Check(releases.Import(AdventureMap.Parse(MapTransfer.Encode(old.Map))).Id == old.Id &&
                releases.List().Count == 2, "reimport old release without duplication");
            releases.Delete(latest, path => Directory.Move(path, Path.Combine(temp.FullName, "new-version-bin")));
            Check(releases.List().Single().Id == old.Id, "remove only one version of a map");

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
