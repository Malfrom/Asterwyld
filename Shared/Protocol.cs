using System.Text.Json.Serialization;

namespace Asterwyld;

public class RuleError(string message, int status = 400) : Exception(message)
{
    public int Status => status;
}

public record Game(string Id, string Title, int Minimum, string Rules, int Maximum = Catalog.Limit);

public static class Catalog
{
    public const int Limit = 8;
    public const int Protocol = 6;
    // The zero-based position is command.Value on the wire. Match the bundled map's selectable order.
    public const string DefaultHero = "Hpal";
    public static IReadOnlyList<string> Heroes { get; } = Array.AsReadOnly<string>([
        DefaultHero, "Obla", "Oshd", "Otch", "Edem", "Emoo", "Harf", "Nbst", "Udre", "Ulic",
        "Nplh", "Ucrl", "Nklj", "Hamg", "H002", "Hblm", "Ewar", "Hvwd", "H000", "H007",
        "Hjai", "H009", "Hmkg", "H008", "N00W"
    ]);
    public static readonly Game[] Games = [
        new("pairs", "Парные руны", 1, "По очереди открывайте по две руны. Найдите все шесть пар вместе за 15 ходов."),
        new("stones", "Последний камень", 2, "В круге 21 камень. Берите по 1, 2 или 3 за ход. Кто заберёт последний, победит."),
        new("adventure", "Карта игроков", 1, "Соберите кристаллы и доберитесь до выхода за отведённые ходы."),
        new("bastion", "Бастион Зорепада", 1, "Выберите одного из 25 героев и защитите бастион в одиночку или в команде до восьми игроков.")
    ];
    public static Game? Find(string? id) => Games.FirstOrDefault(g => g.Id == id);
}

public record Entry(string Name, string? Code, string Game, int Protocol, AdventureMap? Map = null);
public record Welcome(string Token, Guid Id, Board Board);
public record Command(string Action, int Revision, int Value = 0, string? Game = null, AdventureMap? Map = null, string? AcceptMap = null)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public Guid Target { get; init; }
}
public record Member(Guid Id, string Name, bool Ready, string Hero = Catalog.DefaultHero);
// The simulation keeps its original slots even if several guests leave before
// another client receives its first play snapshot.
public record BattleLineup(int Revision, Member[] Members)
{
    public IEnumerable<Guid> Departed(Member[] active) =>
        Members.Skip(1).Select(m => m.Id).Except(active.Select(m => m.Id));
}
public record Board(string Code, int Revision, string Game, Member[] Members,
    string Phase, int Turn, int[] Cards, int Remaining, string Message,
    AdventureMap? Map = null, int Position = 0, int Collected = 0, string Cleared = "", MapOffer? Offer = null)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public BattleLineup? Lineup { get; init; }
}
public record Problem(string Error);

public static class Versions
{
    public static Version? Stable(string? tag) =>
        Version.TryParse(tag?.TrimStart('v'), out var v) && v.Build >= 0 && v.Revision < 0 ? v : null;
}
