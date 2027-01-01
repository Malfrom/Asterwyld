namespace Asterwyld;

public enum Theme { Menu, IcePass, Meadow, Silent, Custom }

public static class Soundtrack
{
    public static Theme For(Board? board)
    {
        if (board == null || board.Phase == "lobby") return Theme.Menu;
        if (board.Game != "adventure") return board.Game is "stones" or "pairs" ? Theme.Meadow : Theme.Silent;
        if (board.Map?.Track != null) return board.Map.AudioData == null ? Theme.Silent : Theme.Custom;
        return board.Map?.Music switch
        {
            "none" => Theme.Silent,
            "ice-pass" => Theme.IcePass,
            null when board.Map?.Title == "Ледяной перевал" => Theme.IcePass,
            _ => Theme.Meadow
        };
    }
}

public readonly record struct AudioSettings(int Music, int Effects)
{
    public static AudioSettings Load(string path)
    {
        try
        {
            if (File.Exists(path) && new FileInfo(path).Length <= 64 &&
                File.ReadAllLines(path) is [var first, var second] &&
                int.TryParse(first, out int m) && int.TryParse(second, out int e) &&
                m is >= 0 and <= 100 && e is >= 0 and <= 100) return new(m, e);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        return new(50, 50);
    }

    public void Save(string path)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path))!);
        File.WriteAllLines(path, [Math.Clamp(Music,0,100).ToString(), Math.Clamp(Effects,0,100).ToString()]);
    }
}

[Flags]
public enum LobbySound { None = 0, Arrival = 1, Departure = 2 }

public static class LobbyChanges
{
    public static LobbySound Compare(Board before, Board after, Guid local)
    {
        if (before.Code != after.Code || after.Revision <= before.Revision ||
            (before.Phase != "lobby" && after.Phase != "lobby")) return LobbySound.None;
        var oldIds = before.Members.Select(m => m.Id).Where(id => id != local).ToHashSet();
        var newIds = after.Members.Select(m => m.Id).Where(id => id != local).ToHashSet();
        return (newIds.IsSubsetOf(oldIds) ? LobbySound.None : LobbySound.Arrival) |
               (oldIds.IsSubsetOf(newIds) ? LobbySound.None : LobbySound.Departure);
    }
}
