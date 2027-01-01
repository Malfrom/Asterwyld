#if WITH_EOS
using Asterwyld;
using System.Collections.Concurrent;
using System.Security.Cryptography;

// Explicit opt-in only. Exercise the real SDK on one thread, like the WPF dispatcher.
internal sealed class EosSmoke : SynchronizationContext
{
    private readonly ConcurrentQueue<Action> callbacks = new();
    public override void Post(SendOrPostCallback d, object? state) => callbacks.Enqueue(() => d(state));

    public static void Run()
    {
        var context = new EosSmoke();
        var previous = Current;
        SetSynchronizationContext(context);
        try
        {
            using var sdk = new EosRuntime(EosConfig.Read() ?? throw new InvalidOperationException("Missing EOS configuration"));
            var test = Check(sdk);
            long deadline = Environment.TickCount64 + 95000;
            while (!test.IsCompleted)
            {
                if (Environment.TickCount64 > deadline) throw new TimeoutException("EOS smoke test");
                sdk.Tick();
                while (context.callbacks.TryDequeue(out var callback)) callback();
                Thread.Sleep(15);
            }
            test.GetAwaiter().GetResult();
        }
        finally { SetSynchronizationContext(previous); }
    }

    private static async Task Check(EosRuntime sdk)
    {
        await sdk.Login("AsterwyldTest");
        Console.WriteLine("OK EOS Device ID login");
        var code = RandomNumberGenerator.GetString("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 8);
        await using (var lobby = new EosLobby(sdk.Platform, sdk.Local))
        {
            await lobby.Open(code, true);
            if (!lobby.Contains(sdk.Local)) throw new InvalidOperationException("Local member missing");
            Console.WriteLine("OK EOS host membership");
            using var packets = new EosPackets(sdk.Platform, sdk.Local, code, lobby.Contains);
            packets.Pump();
            Console.WriteLine("OK EOS P2P initialization");
            await Task.Delay(1500);
            await lobby.VerifyDiscovery();
            Console.WriteLine("OK EOS lobby discovery by ID from host");
        }
        Console.WriteLine("OK EOS lobby shutdown");
    }
}
#endif
