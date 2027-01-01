namespace Asterwyld;

public sealed record MapUpdate(string Commit, MapProject Project, MapRelease Release, string InstalledId)
{
    public static MapProject? ProjectFor(MapGroup group, IEnumerable<MapProject> catalog)
    {
        var matches = catalog.Where(p => p.Kind == "adventure" &&
            p.Title.Equals(group.Title, StringComparison.OrdinalIgnoreCase)).Take(2).ToArray();
        return matches.Length == 1 ? matches[0] : null;
    }

    private static bool Newer(MapRelease release, MapGroup group) =>
        group.Revisions.All(e => e.Map.Version == null ||
            Versions.Stable(release.Version) > Versions.Stable(e.Map.Version));

    // Recheck the live library when the network response arrives or the home screen is rebuilt.
    public bool AppliesTo(MapGroup group) =>
        group.Revisions.Any(e => e.Id == InstalledId) && Newer(Release, group);

    public static async Task<MapUpdate?> Match(string commit, MapProject project, MapGroup group,
        IReadOnlyList<MapRelease> history, Func<MapRelease,Task<AdventureMap>> readLevel)
    {
        // History is validated and sorted numerically by MapReleases.History.
        if (history.Count < 2 || !Newer(history[0], group)) return null;
        var versions = group.Revisions.Select(e => e.Map.Version).ToHashSet();
        var ids = group.Revisions.Select(e => e.Id).ToHashSet();
        foreach (var baseline in history.Skip(1))
        {
            // Only the first published rules can identify a pre-catalog copy without a version.
            bool legacy = baseline == history[^1] && baseline.Track == null && versions.Contains(null);
            if (!legacy && !versions.Contains(baseline.Version)) continue;
            var published = await readLevel(baseline);
            var id = MapLibrary.ContentId(published);
            if (!ids.Contains(id) && legacy) id = MapLibrary.ContentId(published with { Version = null });
            if (ids.Contains(id)) return new MapUpdate(commit,project,history[0],id);
        }
        return null;
    }
}
