namespace Asterwyld;

public sealed record MapSummary(string Description, string Objective, string Rules)
{
    private static string Moves(int count) => count + " " + (count % 100 is >= 11 and <= 14
        ? "ходов" : (count % 10) switch { 1 => "ход", 2 or 3 or 4 => "хода", _ => "ходов" });

    public static MapSummary For(AdventureMap map)
    {
        var cells = string.Concat(map.Rows);
        int gems = cells.Count(tile => tile == '*');
        int width = map.Rows[0].Length;
        string Coordinate(char symbol)
        {
            int index = cells.IndexOf(symbol);
            return $"{(char)('A' + index % width)}{index / width + 1}";
        }

        var description = map.Description ?? (map.Title == "Ледяной перевал"
            ? $"Отряд начинает путь в {Coordinate('S')}. К воротам в {Coordinate('E')} ведут узкие тропы между ледяными скалами."
            : $"Лабиринт для 1–8 игроков. Отряд стартует в {Coordinate('S')}, а выход находится в {Coordinate('E')}.");
        var crystals = gems % 10 == 1 && gems % 100 != 11 ? "кристалла" : "кристаллов";
        var collect = gems == 1 ? "подберите кристалл" : map.Goal == gems
            ? $"соберите все кристаллы ({gems})" : $"соберите {map.Goal} из {gems} {crystals}";
        var objective = $"За {Moves(map.Moves)} {collect} и доберитесь до выхода.";
        var rules = "Игроки по очереди передвигают общего героя на одну клетку вверх, вниз, влево или вправо.";
        if (cells.Contains('#')) rules += " Сквозь стены пройти нельзя.";
        if (cells.Contains('^')) rules += $" Шаг на ловушку стоит {Moves(1 + map.TrapCost)}.";
        return new(description,objective,rules);
    }
}
