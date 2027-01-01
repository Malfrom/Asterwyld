using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Asterwyld;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record AdventureMap(
    [property: JsonRequired, JsonPropertyName("format")] int Format,
    [property: JsonRequired, JsonPropertyName("title")] string Title,
    [property: JsonRequired, JsonPropertyName("rows")] string[] Rows,
    [property: JsonRequired, JsonPropertyName("goal")] int Goal,
    [property: JsonRequired, JsonPropertyName("moves")] int Moves,
    [property: JsonRequired, JsonPropertyName("trapCost")] int TrapCost)
{
    public const int MaxBytes = 16 * 1024;
    // Omit absent metadata so legacy maps retain their exact canonical bytes and library IDs.
    [JsonPropertyName("version"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Version { get; init; }

    [JsonPropertyName("description"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Description { get; init; }

    [JsonPropertyName("music"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Music { get; init; }

    [JsonPropertyName("track"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public MapTrack? Track { get; init; }

    [JsonIgnore]
    public byte[]? AudioData { get; init; }

    public static bool ValidVersion(string? value) => value is { Length: >= 5 and <= 32 } &&
        Versions.Stable(value) is { } v && v.ToString(3) == value;
    private static readonly JsonSerializerOptions FileOptions = new()
    {
        AllowDuplicateProperties = false,
        MaxDepth = 4
    };

    public static AdventureMap Parse(byte[] data)
    {
        if (data is not { Length: > 0 and <= MaxBytes })
            throw new RuleError("Выберите непустой файл карты размером до 16 КБ.");
        ReadOnlySpan<byte> json = data;
        if (json.StartsWith("\uFEFF"u8)) json = json[3..];
        try
        {
            var map = JsonSerializer.Deserialize<AdventureMap>(json, FileOptions)
                ?? throw new RuleError("В файле нет карты.");
            map.Validate();
            return map;
        }
        catch (JsonException)
        {
            throw new RuleError("Проверьте JSON карты и поля format, title, rows, goal, moves, trapCost.");
        }
    }

    public void Validate()
    {
        if (Format != 1) throw new RuleError("Поддерживается только формат карты 1.");
        if (Music is not (null or "ice-pass" or "meadow" or "none"))
            throw new RuleError("Для музыки карты укажите ice-pass, meadow или none.");
        if (Version != null && !ValidVersion(Version))
            throw new RuleError("Версия карты должна состоять из трёх чисел, например 1.2.0.");
        if (Description != null && (Description.Length > 240 || string.IsNullOrWhiteSpace(Description) ||
            Regex.IsMatch(Description, @"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]")))
            throw new RuleError("Описание карты должно содержать от 1 до 240 символов в одну строку.");
        if (Track != null && (Version == null || Music != null || !Track.Valid()))
            throw new RuleError("Проверьте версию карты и описание музыкального файла.");
        if (Title is not { Length: >= 1 and <= 60 } || Title.Trim() != Title ||
            Regex.IsMatch(Title, @"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]"))
            throw new RuleError("Название карты должно содержать от 1 до 60 символов без пробелов по краям и переносов строк.");
        if (Rows is not { Length: >= 3 and <= 9 } || Rows[0] is not { Length: >= 3 and <= 9 } ||
            Rows.Any(row => row == null || row.Length != Rows[0].Length))
            throw new RuleError("Карта должна быть прямоугольной, от 3 до 9 строк и от 3 до 9 столбцов.");
        var cells = string.Concat(Rows);
        if (cells.Any(c => !"#.SE*^".Contains(c)))
            throw new RuleError("Допустимые символы карты — # . S E * ^.");
        if (cells.Count(c => c == 'S') != 1 || cells.Count(c => c == 'E') != 1)
            throw new RuleError("На карте нужны ровно один старт S и один выход E.");
        if (Goal < 1 || Goal > cells.Count(c => c == '*'))
            throw new RuleError("Нужно собрать хотя бы один кристалл. Проверьте их количество на карте.");
        if (Moves is < 1 or > 999 || TrapCost is < 0 or > 99)
            throw new RuleError("Задайте от 1 до 999 ходов и дополнительную стоимость ловушки от 0 до 99.");

        var width = Rows[0].Length;
        int[] offsets = [-1, 1, -width, width];
        var visited = new HashSet<int> { cells.IndexOf('S') };
        var queue = new Queue<int>(visited);
        while (queue.TryDequeue(out var here))
        {
            foreach (var offset in offsets)
            {
                var next = here + offset;
                if (CanMove(here, next) && visited.Add(next)) queue.Enqueue(next);
            }
        }
        for (int i = 0; i < cells.Length; i++)
            if ((cells[i] is 'E' or '*') && !visited.Contains(i))
                throw new RuleError("От старта должен быть проход к выходу и каждому кристаллу.");
    }

    public int StartIndex() => string.Concat(Rows).IndexOf('S');

    public bool CanMove(int from, int to)
    {
        int width = Rows[0].Length, size = width * Rows.Length;
        return from >= 0 && from < size && to >= 0 && to < size &&
            Math.Abs(from / width - to / width) + Math.Abs(from % width - to % width) == 1 &&
            Rows[from / width][from % width] != '#' && Rows[to / width][to % width] != '#';
    }

    public static void ValidateBoard(Board board)
    {
        if (board.Game != "adventure" || board.Cards is not { Length: 12 } || board.Cards.Any(i => i != 0))
            throw new InvalidDataException();
        var map = board.Map ?? throw new InvalidDataException();
        try { map.Validate(); }
        catch (RuleError e) { throw new InvalidDataException("Некорректная сетевая карта.", e); }
        var cells = string.Concat(map.Rows);
        if (board.Position < 0 || board.Position >= cells.Length || cells[board.Position] == '#' ||
            board.Remaining < 0 || board.Remaining > map.Moves ||
            board.Cleared == null || board.Cleared.Length > 3 * cells.Length)
            throw new InvalidDataException();

        // Zero-based row-major indices, strictly increasing and separated by commas.
        int previous = -1, count = 0;
        bool standingOnCollected = false;
        if (board.Cleared.Length > 0)
        {
            foreach (var item in board.Cleared.Split(','))
            {
                if (!int.TryParse(item, NumberStyles.None, CultureInfo.InvariantCulture, out int index) ||
                    item != index.ToString(CultureInfo.InvariantCulture) || index <= previous ||
                    index >= cells.Length || cells[index] != '*') throw new InvalidDataException();
                previous = index;
                count++;
                standingOnCollected |= index == board.Position;
            }
        }
        if (count != board.Collected || (cells[board.Position] == '*' && !standingOnCollected))
            throw new InvalidDataException();
        bool won = cells[board.Position] == 'E' && count >= map.Goal;
        bool valid = board.Phase switch
        {
            "lobby" => board.Position == map.StartIndex() && count == 0 && board.Remaining == 0,
            "play" => !won && board.Remaining > 0,
            "end" => won || board.Remaining == 0,
            _ => false
        };
        if (!valid) throw new InvalidDataException();
    }
}
