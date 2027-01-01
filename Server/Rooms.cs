using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace RuneHall;

public sealed class Rooms(TimeProvider clock, Random? deckRandom = null)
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
                if (Catalog.Find(entry.Game) is null) throw new RuleError("Выберите игру из списка.");
                string code;
                do code = RandomNumberGenerator.GetString(Alphabet, 8);
                while (rooms.ContainsKey(code));
                rooms[code] = room = new Room(code, entry.Game, deckRandom ?? Random.Shared);
            }
            else
            {
                if (!rooms.TryGetValue(entry.Code.Trim().ToUpperInvariant(), out var found))
                    throw new RuleError("Комната не найдена. Проверьте код и адрес сервера.");
                room = found;
                if (room.Phase != "lobby") throw new RuleError("Игра уже началась. Дождитесь возврата в лобби.");
                if (room.Players.Count >= Catalog.Limit) throw new RuleError("В комнате нет свободных мест.");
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
            if (command.Action == "leave")
            {
                Remove(room, player);
                return null;
            }
            if (command.Action != "poll")
            {
                if (room.Revision != command.Revision) throw new RuleError("Состояние изменилось. Повторите действие.", 409);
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
        public bool Ready { get; set; }
        public DateTimeOffset Seen { get; set; } = seen;
    }

    private sealed class Room(string code, string game, Random random)
    {
        public string Code { get; } = code;
        public List<Player> Players { get; } = [];
        public int Revision;
        public string Phase = "lobby";
        private string selected = game;
        private string message = "";
        private int turn, remaining;
        private readonly int[] deck = [1,1,2,2,3,3,4,4,5,5,6,6];
        private readonly int[] visible = new int[12];
        private int first = -1, second = -1;
        private DateTimeOffset revealUntil;

        public Board Snapshot() => new(Code, Revision, selected,
            Players.Select(p => new Member(p.Id, p.Name, p.Ready)).ToArray(),
            Phase, turn, [..visible], remaining, message);

        public void OnDeparture(Player player)
        {
            if (Phase != "lobby")
                Reset(Phase == "end" ? message : $"{player.Name} покинул комнату. Партия прервана.");
        }

        private void Reset(string note)
        {
            message = note;
            Phase = "lobby";
            foreach (var p in Players) p.Ready = false;
            turn = remaining = 0;
            first = second = -1;
            Array.Clear(visible);
        }

        public void Apply(Player player, Command command)
        {
            bool host = Players[0] == player;
            switch (command.Action)
            {
                case "choose" when host && Phase == "lobby" && Catalog.Find(command.Game) != null:
                    selected = command.Game!;
                    Reset("Игра выбрана. Подтвердите готовность.");
                    break;
                case "ready" when !host && Phase == "lobby":
                    player.Ready = !player.Ready;
                    break;
                case "start" when host && Phase == "lobby":
                    if (Players.Count < Catalog.Find(selected)!.Minimum) throw new RuleError("Пригласите ещё одного игрока.");
                    if (Players.Skip(1).Any(p => !p.Ready)) throw new RuleError("Дождитесь готовности всех участников.");
                    Reset("");
                    Phase = "play";
                    remaining = selected == "stones" ? 21 : 15;
                    random.Shuffle(deck);
                    break;
                case "back" when host && Phase != "lobby":
                    Reset("");
                    break;
                case "move" when Phase == "play" && Players[turn] == player:
                    if (selected == "stones") Take(command.Value, player);
                    else Flip(command.Value, player.Seen);
                    break;
                default: throw new RuleError("Сейчас это действие недоступно.");
            }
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
