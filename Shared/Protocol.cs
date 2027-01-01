namespace Asterwyld;

public class RuleError(string message, int status = 400) : Exception(message)
{
    public int Status => status;
}

public record Game(string Id, string Title, int Minimum, string Rules, int Maximum = Catalog.Limit);

public static class Catalog
{
    public const int Limit = 8;
    public const int Protocol = 3;
    public static readonly Game[] Games = [
        new("pairs", "Парные руны", 1, "По очереди открывайте по две руны. Найдите все шесть пар вместе за 15 ходов."),
        new("stones", "Последний камень", 2, "В круге 21 камень. Берите по 1, 2 или 3 за ход. Кто заберёт последний, победит."),
        new("adventure", "Карта игроков", 1, "Соберите кристаллы и доберитесь до выхода за отведённые ходы."),
        new("bastion", "Бастион Зорепада", 1, "Выберите героя и защитите бастион от волн врагов в одиночку или в команде до четырёх игроков.", 4)
    ];
    public static Game? Find(string? id) => Games.FirstOrDefault(g => g.Id == id);
}

public record Entry(string Name, string? Code, string Game, int Protocol, AdventureMap? Map = null);
public record Welcome(string Token, Guid Id, Board Board);
public record Command(string Action, int Revision, int Value = 0, string? Game = null, AdventureMap? Map = null, string? AcceptMap = null);
public record Member(Guid Id, string Name, bool Ready, string Hero = "knight");
public record Board(string Code, int Revision, string Game, Member[] Members,
    string Phase, int Turn, int[] Cards, int Remaining, string Message,
    AdventureMap? Map = null, int Position = 0, int Collected = 0, string Cleared = "", MapOffer? Offer = null);
public record Problem(string Error);

public static class Versions
{
    public static Version? Stable(string? tag) =>
        Version.TryParse(tag?.TrimStart('v'), out var v) && v.Build >= 0 && v.Revision < 0 ? v : null;
}
