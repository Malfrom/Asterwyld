using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace Asterwyld;

public sealed class Rooms(TimeProvider clock, Random? deckRandom = null, bool allowBastion = false,
    string? bastionVersion = null)
{
    private readonly Dictionary<string, Room> rooms = new();
    private readonly Dictionary<string, (Room Room, Player Player)> sessions = new();
    private readonly object gate = new();
    private const string Alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    public Welcome Enter(Entry entry)
    {
        if (entry.Protocol != Catalog.Protocol) throw new RuleError("Обновите клиент. Версия протокола не совпадает.");
        var name = entry.Name?.Trim() ?? "";
        if (!Regex.IsMatch(name, @"\A[\p{L}\p{Nd}_-][\p{L}\p{Nd}_ -]{0,17}\z"))
            throw new RuleError("Введите имя от 1 до 18 символов. Допустимы буквы, цифры, дефис, пробел и _.");
        lock (gate)
        {
            Room room;
            if (entry.Code is null)
            {
                if (rooms.Count >= 1000) throw new RuleError("Сервер заполнен.");
                var game = SelectGame(entry.Game, allowBastion, 1);
                var map = PrepareMap(game.Id, entry.Map);
                string code;
                do code = RandomNumberGenerator.GetString(Alphabet, 8);
                while (rooms.ContainsKey(code));
                rooms[code] = room = new Room(code, game, deckRandom ?? Random.Shared, map, allowBastion,
                    allowBastion && bastionVersion == "0.5.2");
            }
            else
            {
                if (entry.Map != null) throw new RuleError("Только ведущий может выбрать карту.");
                if (!rooms.TryGetValue(entry.Code.Trim().ToUpperInvariant(), out var found))
                    throw new RuleError("Комната не найдена. Проверьте код и адрес сервера.");
                room = found;
                if (room.Phase != "lobby") throw new RuleError("Игра уже началась. Дождитесь возврата в лобби.");
                if (room.Players.Count >= room.Selected.Maximum) throw new RuleError("В комнате нет свободных мест.");
                if (room.Players.Any(p => name.Equals(p.Name, StringComparison.OrdinalIgnoreCase)))
                    throw new RuleError("Это имя уже занято в комнате.");
            }
            var player = new Player(name, clock.GetUtcNow());
            sessions.Add(player.Token, (room, player));
            room.Players.Add(player);
            room.Revision++;
            return new Welcome(player.Token, player.Id, room.Snapshot());
        }
    }

    private static Game SelectGame(string? id, bool allowBastion, int playerCount)
    {
        var game = Catalog.Find(id) ?? throw new RuleError("Выберите игру из списка.");
        if (game.Id == "bastion" && !allowBastion)
            throw new RuleError("Бастион Зорепада доступен в одиночной игре и в комнатах Epic Online Services.");
        if (playerCount > game.Maximum)
            throw new RuleError($"В игре «{game.Title}» могут участвовать до {game.Maximum} игроков.");
        return game;
    }

    private static AdventureMap? PrepareMap(string game, AdventureMap? map)
    {
        if (game != "adventure")
        {
            if (map != null) throw new RuleError("Для этой игры карта не нужна.");
            return null;
        }
        if (map == null) throw new RuleError("Выберите карту для игры.");
        map.Validate();
        return map with { Rows = [.. map.Rows] };
    }

    public Board? Execute(string token, Command command)
    {
        lock (gate)
        {
            if (!sessions.TryGetValue(token, out var session)) throw new RuleError("Вы вышли из комнаты. Введите код заново.", 401);
            var (room, player) = session;
            var now = clock.GetUtcNow();
            room.Tick(now);
            if (Expired(room, player, now))
            {
                Remove(room, player);
                throw new RuleError("Срок сеанса истёк. Введите код заново.", 401);
            }
            player.Seen = now;
            if (command.Map != null && command.Action != "choose")
                throw new RuleError("Карту можно менять только при выборе игры.");
            if (command.Action == "leave")
            {
                Remove(room, player);
                return null;
            }
            if (command.Action != "poll")
            {
                if (room.Revision != command.Revision) throw new RuleError("Состояние изменилось. Повторите действие.", 409);
                if (command.Action == "dismiss")
                {
                    if (!room.InBattle || room.Players[0] != player || command.Target == Guid.Empty ||
                        room.Players.Skip(1).FirstOrDefault(p => p.Id == command.Target) is not { } target)
                        throw new RuleError("Сейчас исключить этого участника нельзя.");
                    Remove(room, target);
                    return room.Snapshot();
                }
                room.Apply(player, command);
                room.Revision++;
            }
            return room.Snapshot();
        }
    }

    private static bool Expired(Room room, Player player, DateTimeOffset now) =>
        room.Players[0] != player && now - player.Seen > TimeSpan.FromSeconds(45);

    public void Sweep()
    {
        lock (gate)
        {
            var now = clock.GetUtcNow();
            foreach (var (room, player) in sessions.Values.Where(s => Expired(s.Room, s.Player, now)).ToArray())
            {
                room.Tick(now);
                Remove(room, player);
            }
        }
    }

    private void Remove(Room room, Player player)
    {
        sessions.Remove(player.Token);
        room.Players.Remove(player);
        if (room.Players.Count == 0) rooms.Remove(room.Code);
        else
        {
            room.OnDeparture(player);
            room.Players[0].Ready = false;
            room.Revision++;
        }
    }

    private sealed class Player(string name, DateTimeOffset seen)
    {
        public Guid Id { get; } = Guid.NewGuid();
        public string Token { get; } = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        public string Name { get; } = name;
        public string Hero { get; set; } = Catalog.DefaultHero;
        public bool Ready { get; set; }
        public DateTimeOffset Seen { get; set; } = seen;
    }

    private sealed class Room(string code, Game game, Random random, AdventureMap? initialMap, bool allowBastion,
        bool persistentBattle)
    {
        public string Code { get; } = code;
        public List<Player> Players { get; } = [];
        public int Revision;
        public string Phase = "lobby";
        public Game Selected { get; private set; } = game;
        private AdventureMap? map = initialMap;
        private int position = initialMap?.StartIndex() ?? 0;
        private readonly SortedSet<int> cleared = [];
        private string message = "";
        private int turn, remaining;
        private readonly int[] deck = [1,1,2,2,3,3,4,4,5,5,6,6];
        private readonly int[] visible = new int[12];
        private int first = -1, second = -1;
        private DateTimeOffset revealUntil;

        private BattleLineup? lineup;
        public bool InBattle => lineup != null && Phase == "play" && Selected.Id == "bastion";
        private Member[] Members() => Players.Select(p => new Member(p.Id, p.Name, p.Ready, p.Hero)).ToArray();

        public Board Snapshot() => new(Code, Revision, Selected.Id, Members(),
            Phase, turn, [..visible], remaining, message,
            map == null ? null : map with { Rows = [.. map.Rows] }, position, cleared.Count, string.Join(",", cleared))
        {
            Lineup = lineup == null ? null : lineup with { Members = [.. lineup.Members] }
        };

        public void OnDeparture(Player player)
        {
            if (InBattle && player.Id != lineup!.Members[0].Id) return;
            if (Phase != "lobby")
                Reset(Phase == "end" ? message : $"{player.Name} покинул комнату. Партия прервана.");
        }

        private void Reset(string note)
        {
            lineup = null;
            message = note;
            Phase = "lobby";
            foreach (var p in Players) p.Ready = false;
            turn = remaining = 0;
            position = map?.StartIndex() ?? 0;
            cleared.Clear();
            first = second = -1;
            Array.Clear(visible);
        }

        public void Apply(Player player, Command command)
        {
            bool host = Players[0] == player;
            switch (command.Action)
            {
                case "choose" when host && Phase == "lobby":
                    var next = SelectGame(command.Game, allowBastion, Players.Count);
                    map = PrepareMap(next.Id, command.Map);
                    Selected = next;
                    Reset("Игра выбрана. Подтвердите готовность.");
                    break;
                case "hero" when Phase == "lobby" && Selected.Id == "bastion":
                    if (command.Value < 0 || command.Value >= Catalog.Heroes.Count)
                        throw new RuleError("Выберите героя из списка.");
                    var hero = Catalog.Heroes[command.Value];
                    if (player.Hero != hero)
                    {
                        player.Hero = hero;
                        player.Ready = false;
                    }
                    break;
                case "ready" when !host && Phase == "lobby":
                    player.Ready = !player.Ready;
                    break;
                case "start" when host && Phase == "lobby":
                    if (Players.Count < Selected.Minimum) throw new RuleError("Пригласите ещё одного игрока.");
                    if (Players.Skip(1).Any(p => !p.Ready)) throw new RuleError("Дождитесь готовности всех участников.");
                    Reset("");
                    Phase = "play";
                    if (Selected.Id == "bastion")
                    {
                        if (persistentBattle) lineup = new(Revision + 1, Members());
                        break;
                    }
                    remaining = map?.Moves ?? (Selected.Id == "stones" ? 21 : 15);
                    if (Selected.Id == "pairs") random.Shuffle(deck);
                    break;
                case "back" when host && Phase != "lobby":
                    Reset("");
                    break;
                case "move" when Phase == "play" && Selected.Id != "bastion" && Players[turn] == player:
                    if (map != null) Walk(map, command.Value);
                    else if (Selected.Id == "stones") Take(command.Value, player);
                    else Flip(command.Value, player.Seen);
                    break;
                default: throw new RuleError("Сейчас это действие недоступно.");
            }
        }

        private void Walk(AdventureMap level, int target)
        {
            if (!level.CanMove(position, target))
                throw new RuleError("Выберите соседнюю свободную клетку по горизонтали или вертикали.");
            position = target;
            int width = level.Rows[0].Length;
            char tile = level.Rows[target / width][target % width];
            int cost = 1 + (tile == '^' ? level.TrapCost : 0);
            remaining = Math.Max(0, remaining - cost);
            message = tile switch
            {
                '*' when cleared.Add(target) => $"Собрано кристаллов — {cleared.Count}. Цель — {level.Goal}.",
                '^' => $"Ловушка! Стоимость шага — {cost}.",
                'E' when cleared.Count < level.Goal => $"Для выхода не хватает кристаллов — {level.Goal - cleared.Count}.",
                _ => ""
            };
            if (tile == 'E' && cleared.Count >= level.Goal) Finish("Победа! Команда собрала кристаллы и дошла до выхода.");
            else if (remaining == 0) Finish("Ходы закончились. Попробуйте ещё раз!");
            else Next();
        }

        private void Take(int count, Player player)
        {
            if (count < 1 || count > 3 || count > remaining) throw new RuleError("Недопустимое число камней.");
            remaining -= count;
            message = $"{player.Name} берёт {count}.";
            if (remaining == 0) Finish($"Победа! Последний камень забирает {player.Name}.");
            else Next();
        }

        private void Flip(int index, DateTimeOffset now)
        {
            if (index < 0 || index >= deck.Length || visible[index] != 0) throw new RuleError("Выберите закрытую руну.");
            visible[index] = deck[index];
            if (first < 0) { first = index; return; }
            remaining--;
            second = index;
            Phase = "reveal";
            revealUntil = now.AddMilliseconds(1700);
        }

        public void Tick(DateTimeOffset now)
        {
            if (Phase != "reveal" || now < revealUntil) return;
            if (deck[first] != deck[second]) visible[first] = visible[second] = 0;
            first = second = -1;
            if (!visible.Contains(0)) Finish("Победа! Все шесть пар найдены.");
            else if (remaining == 0) Finish("Ходы закончились. Попробуйте ещё раз!");
            else { Phase = "play"; Next(); }
            Revision++;
        }

        private void Next() => turn = (turn + 1) % Players.Count;
        private void Finish(string result) { Phase = "end"; message = result; }
    }
}
