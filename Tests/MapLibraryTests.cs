using System.IO.Compression;
using System.Text.Json;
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

    private static JsonElement ReadJson(ZipArchive archive, string name)
    {
        using var entry = archive.GetEntry(name)!.Open();
        return JsonSerializer.Deserialize<JsonElement>(entry);
    }

    private static void CheckBattleLibrary(string catalog, MapProject project, MapRelease[] history)
    {
        var root = Directory.CreateTempSubdirectory("battle-test-");
        try
        {
            var library = new MapLibrary(root.FullName);
            var current = history.First();
            var old = history.Last();
            var bytes = File.ReadAllBytes(Path.Combine(catalog,current.File(project)));
            library.InstallBattle(current,bytes);
            library.InstallBattle(old,File.ReadAllBytes(Path.Combine(catalog,old.File(project))));
            Check(library.HasBattle(current) && library.HasBattle(old) && library.ReadBattle(current).SequenceEqual(bytes),
                "realtime revisions coexist and export unchanged");
            var path = root.GetFiles($"*-{current.Version}.zip").Single().FullName;
            var damaged = bytes.ToArray();
            damaged[100] ^= 1;
            try { library.InstallBattle(current,damaged); throw new Exception("accepted tampered map"); }
            catch (RuleError) { Check(library.HasBattle(current),"bad download preserves valid archive"); }
            File.WriteAllBytes(path,damaged);
            Check(!library.HasBattle(current) && library.HasBattle(old),"isolate corrupt archive");
            library.InstallBattle(current,bytes);
            Check(library.HasBattle(current) && File.ReadAllBytes(root.GetFiles("*.damaged-*").Single().FullName)
                .SequenceEqual(damaged),"repair preserves original data");
            library.DeleteBattle(old,File.Delete);
            Check(!library.HasBattle(old) && library.HasBattle(current),"delete only selected revision");
        }
        finally { root.Delete(true); }
    }

    private static void CheckBastion(ZipArchive archive, JsonElement scenario, MapRelease release)
    {
        Check(release.Image != null && scenario.GetProperty("id").GetString() == "starfall-bastion",
            $"Bastion {release.Version} preview and scenario");
        if (release.Version is "0.1.0" or "0.2.0")
        {
            var heroes = scenario.GetProperty("heroes");
            Check(scenario.GetProperty("waves").GetArrayLength() == 6 &&
                heroes.GetProperty("knight").GetProperty("attackType").GetString() == "cleave" &&
                heroes.GetProperty("ranger").GetProperty("attackType").GetString() == "shot" &&
                heroes.GetProperty("mage").GetProperty("attackType").GetString() == "splash",
                "archived defense heroes and attacks");
            return;
        }

        var roster = ReadJson(archive, "roster.json");
        var campaign = ReadJson(archive, "campaign.json");
        var champions = roster.GetProperty("heroes");
        Check(scenario.GetProperty("siege").GetBoolean() && archive.GetEntry("goods.json") != null &&
            roster.GetProperty("selectable").EnumerateArray().Select(v => v.GetString()).SequenceEqual(Catalog.Heroes) &&
            Catalog.Heroes.All(kind => champions.GetProperty(kind).GetProperty("name").GetString()?.Length > 0 &&
                champions.GetProperty(kind).GetProperty("description").GetString()?.Length > 0),
            "siege map matches network roster and picker");
        var objectives = campaign.GetProperty("objective");
        var main = campaign.GetProperty("main");
        string[] stages = ["defense", "towers", "countdown", "siege"];
        var rules = stages.Select(stage => objectives.GetProperty(stage).GetString())
            .Concat([main[1].GetString(), main[2].GetString()]);
        Check(campaign.GetProperty("director").GetProperty("lanes").GetArrayLength() == 8 &&
            release.Brief!.Rules == string.Join(". ", rules) + ".", "siege brief matches campaign stages");
        if (release.Version is "0.5.1" or "0.5.2")
            Check(campaign.GetProperty("combat").GetProperty("nativeWeapons").GetBoolean() &&
                campaign.GetProperty("fortifications").GetProperty("types").EnumerateObject()
                    .All(tower => tower.Value.GetProperty("weapons").GetArrayLength() > 0),
                $"Bastion {release.Version} enemy and tower attacks");
        if (release.Version == "0.5.2")
        {
            var combat = campaign.GetProperty("combat");
            Check(combat.GetProperty("projectiles").GetBoolean() &&
                combat.GetProperty("targeting").GetBoolean() && combat.GetProperty("nativeStats").GetBoolean() &&
                combat.GetProperty("experience").GetProperty("award").GetString() == "floor" &&
                campaign.GetProperty("orders").GetProperty("northSkills").GetArrayLength() > 0,
                "Bastion 0.5.2 flight, targeting, XP and northern waves");
            Check(archive.GetEntry("music.mp3")?.Length > 0 && archive.GetEntry("heroes.png")?.Length > 0 &&
                campaign.GetProperty("fortifications").GetProperty("types").EnumerateObject()
                    .SelectMany(t => t.Value.GetProperty("weapons").EnumerateArray())
                    .All(w => w.GetProperty("speed").GetInt32() > 0), "Bastion soundtrack, portraits and projectile speeds");
        }
    }

    public static void Run()
    {
        string catalog = Path.Combine(AppContext.BaseDirectory, "Maps");
        var projects = MapReleases.Catalog(File.ReadAllBytes(Path.Combine(catalog, "catalog.json")));
        var bastion = projects.Single(p => p.Id == "StarfallBastion");
        Check(bastion.Kind == "realtime" && MapReleases.Search(projects, "Бастион", true).Contains(bastion),
            "Bastion is a downloadable realtime map");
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
            if (project == bastion)
            {
                CheckBattleLibrary(catalog,project,history);
                Check(history.Select(r => r.Version).SequenceEqual(["0.5.2", "0.5.1", "0.5.0", "0.4.0", "0.3.0", "0.2.0", "0.1.0"]),
                    "complete Bastion release history, newest first");
            }
            foreach (var revision in history)
            {
                var payload = File.ReadAllBytes(Path.Combine(catalog, revision.File(project)));
                revision.Verify(payload);
                if (project.Kind == "adventure")
                {
                    var level = revision.Read(project, payload);
                    var preview = revision.Preview?.ToMap(project, revision.Version);
                    Check(preview is { AudioData: null, Track: null } && preview.Version == level.Version &&
                        preview.Rows.SequenceEqual(level.Rows) && MapSummary.For(preview) == MapSummary.For(level),
                        "catalog preview matches installed map without music");
                    Check((revision with { Preview = null }).Read(project, payload).Version == revision.Version,
                        "older catalog entries still download");
                    var altered = FieldPreview.From(level) with { Moves = level.Moves + 1 };
                    try { (revision with { Preview = altered }).Read(project, payload); throw new Exception("preview mismatch"); }
                    catch (RuleError) { Check(true, "catalog preview mismatch rejected"); }
                    Check(level.Version == revision.Version, "Git version and title match");
                    if (level.Track is { } track)
                    {
                        var wav = File.ReadAllBytes(Path.Combine(catalog,project.Id,revision.Version,"music.wav"));
                        track.Verify(wav);
                        Check(track == revision.Track && track.Project == project.Id, "music belongs to this Git revision");
                    }
                    try { (revision with { Version = "99.99.99" }).Read(project, payload); throw new Exception("version mismatch"); }
                    catch (RuleError) { Check(true, "Git version mismatch rejected"); }
                }
                else
                {
                    using var archive = new ZipArchive(new MemoryStream(payload));
                    if (revision.Image is { } image)
                    {
                        var png = File.ReadAllBytes(Path.Combine(catalog,project.Id,revision.Version,ArenaImage.FileName));
                        image.Verify(png);
                        using var arena = archive.GetEntry("arena.png")!.Open();
                        using var original = new MemoryStream();
                        arena.CopyTo(original);
                        Check(original.ToArray().SequenceEqual(png), "arena preview matches archived artwork");
                        Reject(() => (image with { Bytes = 5 * 1024 * 1024 }).Verify(png), "arena preview size limit");
                        png[^1] ^= 1;
                        Reject(() => image.Verify(png), "arena preview wrong digest");
                        png[16] = 127;
                        var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(png));
                        Reject(() => (image with { Sha256 = hash }).Verify(png), "arena preview pixel limit");
                    }
                    var scenario = ReadJson(archive, "scenario.json");
                    Check(revision.Brief != null &&
                        revision.Brief.Objective.TrimEnd('.') == scenario.GetProperty("objective").GetString()!.TrimEnd('.') &&
                        (scenario.TryGetProperty("siege", out var siege) && siege.GetBoolean() ||
                            revision.Brief.Rules == scenario.GetProperty("guide").GetString()),
                        "catalog realtime brief matches published scenario");
                    Check(scenario.GetProperty("version").GetString() == revision.Version &&
                        scenario.GetProperty("title").GetString() == project.Title, "Git realtime version and title match");
                    if (project == bastion) CheckBastion(archive, scenario, revision);
                }
                payload[0] ^= 1;
                try { revision.Verify(payload); throw new Exception("accepted tampered map"); }
                catch (RuleError) { Check(true, "Git content mismatch rejected"); }
            }
        }
        var sample = new AdventureMap(1,"Ледяной перевал",["S*E","...","..."],1,8,2) { Description="Пройти ущелье" };
        var samplePreview = FieldPreview.From(sample);
        Check(samplePreview.ToMap(search[0],"1.2.3").Description == sample.Description, "preview retains author text");
        try { (samplePreview with { Rows=["S"] }).ToMap(search[0],"1.2.3"); throw new Exception("preview size"); }
        catch (RuleError) { Check(true,"malformed catalog preview rejected"); }
        Reject(() => MapReleases.Catalog("""[{"id":"../x","kind":"adventure","title":"A"}]"""u8.ToArray()), "Git path traversal");
        var temp = Directory.CreateTempSubdirectory("Asterwyld-");
        try
        {
            string root = Path.Combine(temp.FullName, "data", "maps");
            var library = new MapLibrary(root);
            Check(library.List().Count == 0, "new library");
            var map = new AdventureMap(1, "../Шахта", ["S*E", "...", "..."], 1, 5, 0);
            var wavData = MapTrack.Wave(new byte[128000]);
            var musical = map with { Version = "2.0.0", Track = MapTrack.Describe("Test", wavData), AudioData = wavData };
            Check(MapTransfer.Encode(musical).Length < 1000 && AdventureMap.Parse(MapTransfer.Encode(musical)).AudioData == null,
                "audio bytes stay out of JSON");
            void BadTrack(Action test, string label)
            {
                try { test(); throw new Exception(label); }
                catch (RuleError) { Check(true,label); }
            }
            BadTrack(() => library.Import(musical with {AudioData=null}),"no partial install without music");
            BadTrack(() => library.Import(musical with {Track=musical.Track with {Project="../x"}}),"reject music path");
            BadTrack(() => library.Import(musical with {AudioData=new byte[wavData.Length]}),"reject damaged soundtrack");
            BadTrack(() => MapTrack.Describe("Test",new byte[wavData.Length]),"reject malformed WAV with matching hash");
            var withSong = library.Import(musical);
            var sibling = library.Import(musical with { Version="2.1.0" });
            Check(new MapLibrary(root).LoadTrack(withSong.Map)!.SequenceEqual(wavData), "offline music after reopening");
            var export = library.ExportWithTrack(withSong.Map,temp.FullName);
            Check(File.ReadAllBytes(Path.Combine(export,"music.wav")).SequenceEqual(wavData) &&
                AdventureMap.Parse(File.ReadAllBytes(Path.Combine(export,"level.asterwyld"))).Track == musical.Track,
                "export map and music together");
            BadTrack(() => library.ExportWithTrack(withSong.Map,temp.FullName),"export does not overwrite existing music");
            var audioFile = Path.Combine(withSong.DirectoryPath,"music.wav");
            var changedSong = wavData.ToArray();
            changedSong[^1] = 100;
            File.WriteAllBytes(audioFile,changedSong);
            Reject(() => library.Delete(withSong, _ => throw new Exception("changed music deleted")), "protect changed music");
            File.WriteAllBytes(audioFile,wavData);
            library.Delete(withSong, path => Directory.Move(path,Path.Combine(temp.FullName,"music-bin")));
            Check(File.Exists(Path.Combine(temp.FullName,"music-bin","music.wav")) &&
                library.LoadTrack(sibling.Map)!.SequenceEqual(wavData), "delete music only for selected version");
            library.Delete(sibling, path => Directory.Move(path,Path.Combine(temp.FullName,"other-bin")));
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

            var grouped = new MapLibrary(Path.Combine(temp.FullName, "grouped"));
            Check(grouped.Groups().Count == 0, "empty grouped library");
            var top = grouped.Import(entry.Map with { Version = "1.10.0" });
            var older = grouped.Import(entry.Map with { Version = "1.9.0" });
            var alternative = grouped.Import(older.Map with { Moves = 9 });
            var unnumbered = grouped.Import(entry.Map);
            grouped.Import(entry.Map with { Title = "Тропа", Version = "3.0.0" });
            var groups = grouped.Groups();
            var mine = groups.Single(g => g.Title == entry.Map.Title);
            Check(groups.Count == 2 && mine.Revisions.Count == 4, "one row per map title");
            Check(mine.Select(null).Id == top.Id && mine.Revisions.Last().Id == unnumbered.Id,
                "highest version first even after installing older and unnumbered copies");
            Check(mine.Select(older.Id).Id == older.Id && mine.Select(alternative.Id).Id == alternative.Id,
                "select exact content when version labels match");
            Check(mine.Select("missing").Id == top.Id, "stale choice falls back to highest version");
            grouped.Delete(top, path => Directory.Move(path,Path.Combine(temp.FullName,"top-bin")));
            var afterDelete = grouped.Groups().Single(g => g.Title == mine.Title);
            Check(afterDelete.Select(top.Id).Map.Version == "1.9.0" && afterDelete.Revisions.Count == 3,
                "fall back to highest remaining version of the same map");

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
