#if WITH_EOS
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Threading;
using Asterwyld;

// Two distinct EOS Device IDs are required. No test hooks in the game or on the public network.
internal static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        if (args is not ["host" or "guest", _]) return 2;
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        app.Startup += async (_,_) =>
        {
            try
            {
                await Run(args).WaitAsync(TimeSpan.FromSeconds(150));
                Console.WriteLine("PASS " + args[0]);
                app.Shutdown(0);
            }
            catch (Exception ex) { Console.WriteLine(ex); app.Shutdown(1); }
        };
        return app.Run();
    }

    private static async Task Run(string[] args)
    {
        using var sdk = new EosRuntime(EosConfig.Read() ?? throw new InvalidOperationException("EOS configuration required"));
        OnlineRoom? active = null;
        var timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(20) };
        timer.Tick += (_,_) => { sdk.Tick(); active?.Pump(); };
        timer.Start();
        try
        {
            await sdk.Login(args[0]);
            await using var room = active = new OnlineRoom(sdk,Bastion.NetworkVersion);
            if (args[0] == "host") await Host(room, args[1]);
            else await Probe.Guest(room, args[1]);
        }
        finally { timer.Stop(); }
    }

    private static async Task Host(OnlineRoom room, string file)
    {
        var library = new MapLibrary(Path.Combine(AppContext.BaseDirectory,"TestMaps"));
        library.InstallBattle(Bastion.Network,File.ReadAllBytes(Path.Combine("Maps","StarfallBastion",Bastion.NetworkVersion,"map.zip")));
        Bastion.Select(library,Bastion.Network);
        var open = await room.Open("North", "bastion", null, null);
        var board = (await room.Send(new("hero", open.Board.Revision, 1)))!;
        if (board.Code.Length != 8) throw new InvalidDataException();
        File.WriteAllText(file, board.Code);
        Console.WriteLine("Room created, waiting for guest");
        do
        {
            await Task.Delay(250);
            board = (await room.Send(new("poll",0)))!;
        } while (board.Members.Length != 2 || !board.Members[1].Ready);
        board = (await room.Send(new("start",board.Revision)))!;
        if (board.Phase != "play" || board.Members[1].Hero != "Oshd") throw new InvalidDataException();
        Console.WriteLine("Two heroes, room started");
        var view = new BattleView();
        var window = new Window { Width = 960, Height = 540, Content = view, ShowActivated = false,
            WindowStyle = WindowStyle.None, ShowInTaskbar = false, Opacity = 0 };
        window.Show();
        try
        {
            int snapshots = 0, inputs = 0;
            room.BattleReceived += view.Deliver;
            room.BattleReceived += (_,_) => inputs++;
            view.Outbound += msg => { snapshots++; room.SendBattle(msg); };
            await view.Start(board.Members,open.Id,false,0,0).WaitAsync(TimeSpan.FromSeconds(25));
            Console.WriteLine("WebView2 ready");
            // Exercise the same lobby shortcut the host sees after every peer has said hello.
            const string quick = """(() => { const b=document.querySelector('#draft:not([hidden]) #draft-quick'); if(!b)return false; b.click(); return true; })()""";
            for (int attempt=0; ; attempt++)
            {
                if (attempt>=450) throw new TimeoutException("Lobby selection button did not appear");
                if (await view.CoreWebView2.ExecuteScriptAsync(quick) == "true") break;
                await Task.Delay(100);
            }
            while (board.Phase == "play" && board.Members.Length > 1)
            {
                await Task.Delay(400);
                board = (await room.Send(new("poll",0)))!;
            }
            Console.WriteLine($"Sent {snapshots} snapshots, received {inputs} guest messages");
            if (snapshots < 10 || inputs < 3 || board.Phase != "play" || board.Members.Length != 1 ||
                board.Lineup?.Members.Length != 2)
                throw new InvalidDataException("Game ended before the guest completed its actions");
            if ((await room.Send(new("back",board.Revision)))?.Phase != "lobby") throw new InvalidDataException();
        }
        finally
        {
            room.BattleReceived -= view.Deliver;
            view.ShutdownBattle();
            window.Close();
        }
    }
}
#else
throw new InvalidOperationException("Build with EOS enabled.");
#endif
