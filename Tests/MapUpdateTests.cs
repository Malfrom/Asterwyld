using Asterwyld;

internal static class MapUpdateTests
{
    private static void Check(bool success, string label)
    {
        if (!success) throw new Exception(label);
        Console.WriteLine("OK map update " + label);
    }

    public static async Task Run()
    {
        var catalog = Path.Combine(AppContext.BaseDirectory, "Maps");
        var project = MapReleases.Catalog(File.ReadAllBytes(Path.Combine(catalog, "catalog.json"))).Single(p => p.Id == "IcePass");
        var history = MapReleases.History(project, File.ReadAllBytes(Path.Combine(catalog, project.Id, "versions.json")));
        var first = history.Single(r => r.Version == "1.0.0");
        var next = history.Single(r => r.Version == "1.1.0");
        var oldest = first.Read(project, File.ReadAllBytes(Path.Combine(catalog,first.File(project))));
        var latest = next.Read(project, File.ReadAllBytes(Path.Combine(catalog,next.File(project))));
        const string commit = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        int reads = 0;
        Task<AdventureMap> ReadOld(MapRelease release)
        {
            if (release != first) throw new Exception("New package requested during check");
            reads++;
            return Task.FromResult(oldest);
        }
        Task<MapUpdate?> Find(MapGroup group) =>
            MapUpdate.Match(commit, project, group, [next,first], ReadOld);
        var temp = Directory.CreateTempSubdirectory("AsterwyldUpdates-");
        try
        {
            var library = new MapLibrary(temp.FullName);
            var legacy = library.Import(oldest with { Version = null });
            var group = library.Groups().Single();
            var offer = await Find(group);
            Check(offer?.Release == next && offer.Commit == commit && offer.AppliesTo(group), "recognize original unnumbered map");
            var old = library.Import(oldest);
            group = library.Groups().Single();
            offer = await Find(group);
            Check(offer?.Release == next && reads == 2, "read only installed rules before click");
            var fork = library.Import(oldest with { Moves = 45 });
            Check(await Find(new MapGroup(group.Title,[fork])) == null, "unrelated same-title map");
            Check((await Find(group with {Revisions=[fork,legacy]}))?.InstalledId == legacy.Id,
                "local edit does not hide original legacy map");
            Check(MapUpdate.ProjectFor(group,[project,project with {Id="Other"}]) == null, "ambiguous catalog");
            Check(MapUpdate.ProjectFor(group,[project with { Kind="realtime" }]) == null, "unsupported scenario");
            Check(MapUpdate.ProjectFor(group,[project]) == project, "downloadable catalog match");
            var audio = File.ReadAllBytes(Path.Combine(catalog,project.Id,next.Version,MapTrack.FileName));
            var installed = library.Import(latest with { AudioData=audio });
            group = library.Groups().Single();
            Check(!offer!.AppliesTo(group) && await Find(group) == null, "no repeat when older revision is selected");
            Check(group.Revisions.Count == 4 && group.Select(old.Id).Id == old.Id &&
                group.Select(legacy.Id).Id == legacy.Id && group.Select(null).Id == installed.Id &&
                library.LoadTrack(installed.Map)!.SequenceEqual(audio), "retain all old revisions and install music");
            var numeric = group with { Revisions=[old with { Map=old.Map with {Version="1.10.0"} }] };
            Check(await MapUpdate.Match(commit,project,numeric,[next with {Version="1.9.0"},first],ReadOld)==null,
                "never downgrade higher numeric version");
        }
        finally { temp.Delete(true); }
    }
}
