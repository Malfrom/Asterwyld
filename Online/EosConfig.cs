using System.Text.Json;

namespace Asterwyld;

public interface IOnlineRoom : IAsyncDisposable
{
    bool Hosting { get; }
    event Action<Guid, string>? BattleReceived;
    void SendBattle(string json);
    Task<Welcome> Open(string name, string game, AdventureMap? map, string? invitation);
    Task<Board?> Send(Command cmd);
    void Pump();
}

public sealed record EosConfig(string ProductId, string SandboxId, string DeploymentId, string ClientId, string ClientSecret)
{
    public override string ToString() => "Asterwyld EOS";
    public static EosConfig? Read()
    {
        using var resource = typeof(EosConfig).Assembly.GetManifestResourceStream("Asterwyld.eos.json");
        if (resource == null) return null;
        var cfg = JsonSerializer.Deserialize<EosConfig>(resource);
        if (cfg == null || new[] { cfg.ProductId, cfg.SandboxId, cfg.DeploymentId, cfg.ClientId, cfg.ClientSecret }
            .Any(s => string.IsNullOrWhiteSpace(s) || s.Any(char.IsWhiteSpace)))
            throw new InvalidDataException("Проверьте параметры EOS.");
        return cfg;
    }
}
