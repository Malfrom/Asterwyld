#if WITH_EOS
using Asterwyld;
using System.IO;
using System.Text.Json;

internal static class Probe
{
    public static async Task Guest(OnlineRoom room, string code)
    {
        var joined = await room.Open("South","",null,code);
        var board = joined.Board;
        if (board.Game != "bastion" || board.Members[0].Hero != "Obla") throw new InvalidDataException();
        board = (await room.Send(new("hero",board.Revision,2)))!;
        board = (await room.Send(new("ready",board.Revision)))!;
        while (board.Phase != "play")
        {
            await Task.Delay(250);
            board = (await room.Send(new("poll",0)))!;
        }
        Console.WriteLine("Joined by code, Oshd ready");
        int snapshots = 0, peak = 0;
        double? initialGold = null;
        bool moved = false, bought = false, wave = false;
        room.BattleReceived += (sender, msg) =>
        {
            if (sender != board.Members[0].Id) throw new InvalidDataException("Unexpected sender");
            using var doc = JsonDocument.Parse(msg);
            if (doc.RootElement.GetProperty("type").GetString() != "state") throw new InvalidDataException("Expected state");
            peak = Math.Max(peak, System.Text.Encoding.UTF8.GetByteCount(msg));
            var s = doc.RootElement.GetProperty("state");
            if (s.TryGetProperty("draft", out var draft) && draft.GetProperty("waiting").GetBoolean()) return;
            var hero = s.GetProperty("heroes")[1];
            if (hero.GetProperty("id").GetGuid() != joined.Id || hero.GetProperty("kind").GetString() != "Oshd")
                throw new InvalidDataException("Hero mismatch");
            snapshots++;
            var gold = hero.GetProperty("gold").GetDouble();
            initialGold ??= gold;
            bought |= gold < initialGold && hero.GetProperty("bag").GetArrayLength() > 0;
            moved |= hero.GetProperty("x").GetDouble() < -900;
            wave |= s.GetProperty("phase").GetString() == "fight" && s.GetProperty("wave").GetInt32() > 0 &&
                s.GetProperty("enemies").GetArrayLength() > 0;
        };
        while (snapshots == 0)
        {
            room.SendBattle("""{"type":"hello"}""");
            await Task.Delay(450);
        }
        room.SendBattle("""{"type":"input","input":{"type":"buy","shop":"ngme","item":"pghe"}}""");
        room.SendBattle("""{"type":"input","input":{"type":"go","x":-1400,"y":-8000}}""");
        for (int i=0; i<160 && !(moved && bought && wave); i++)
        {
            await Task.Delay(350);
            if ((await room.Send(new("poll",0)))!.Phase != "play") throw new InvalidDataException();
        }
        Console.WriteLine($"Snapshots {snapshots}, peak {peak} B, moved {moved}, bought {bought}, wave {wave}");
        if (!moved || !bought || !wave || snapshots < 10 || peak > 65536) throw new InvalidDataException();
        await room.Send(new("leave",0));
    }
}
#endif
