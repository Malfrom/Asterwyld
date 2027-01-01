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
        if (board.Game != "bastion" || board.Members[0].Hero != "ranger") throw new InvalidDataException();
        board = (await room.Send(new("hero",board.Revision,2)))!;
        board = (await room.Send(new("ready",board.Revision)))!;
        while (board.Phase != "play")
        {
            await Task.Delay(250);
            board = (await room.Send(new("poll",0)))!;
        }
        Console.WriteLine("Joined by code, mage ready");
        int snapshots = 0;
        bool moved = false, bought = false, wave = false;
        room.BattleReceived += (sender, msg) =>
        {
            if (sender != board.Members[0].Id) throw new InvalidDataException("Unexpected sender");
            using var doc = JsonDocument.Parse(msg);
            var s = doc.RootElement.GetProperty("state");
            var hero = s.GetProperty("heroes")[1];
            if (hero.GetProperty("id").GetGuid() != joined.Id || hero.GetProperty("kind").GetString() != "mage")
                throw new InvalidDataException("Hero mismatch");
            snapshots++;
            bought |= hero.GetProperty("power").GetInt32() == 1;
            moved |= hero.GetProperty("x").GetDouble() < 450;
            wave |= s.GetProperty("enemies").GetArrayLength() > 0;
        };
        while (snapshots == 0)
        {
            room.SendBattle("""{"type":"hello"}""");
            await Task.Delay(450);
        }
        room.SendBattle("""{"type":"input","input":{"type":"buy","item":"power"}}""");
        room.SendBattle("""{"type":"input","input":{"type":"go","x":400,"y":250}}""");
        for (int i=0; i<75 && !(moved && bought && wave); i++)
        {
            await Task.Delay(350);
            if ((await room.Send(new("poll",0)))!.Phase != "play") throw new InvalidDataException();
        }
        Console.WriteLine($"Snapshots {snapshots}, moved {moved}, bought {bought}, wave {wave}");
        if (!moved || !bought || !wave || snapshots < 10) throw new InvalidDataException();
        await room.Send(new("leave",0));
    }
}
#endif
