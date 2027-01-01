using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Threading.RateLimiting;

namespace Asterwyld;

public sealed class DirectHost : IAsyncDisposable
{
    private readonly WebApplication app;
    private readonly X509Certificate2 certificate;
    private readonly Rooms rooms = new(TimeProvider.System);
    public Welcome Owner { get; }
    public string Pin { get; }

    public DirectHost(string name, string game, int port = Invite.Port, bool loopback = false, AdventureMap? map = null)
    {
        Owner = rooms.Enter(new Entry(name, null, game, Catalog.Protocol, map));
        using var key = RSA.Create(2048);
        var request = new CertificateRequest("CN=Asterwyld", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        using var ephemeral = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-5), DateTimeOffset.UtcNow.AddDays(2));
        certificate = X509CertificateLoader.LoadPkcs12(ephemeral.Export(X509ContentType.Pfx), null);
        Pin = Invite.Fingerprint(certificate);

        var builder = WebApplication.CreateEmptyBuilder(new WebApplicationOptions
        {
            ApplicationName = typeof(DirectHost).Assembly.GetName().Name
        });
        builder.Logging.ClearProviders();
        builder.WebHost.UseKestrel(o =>
        {
            o.Limits.MaxRequestBodySize = 4096;
            o.Limits.MaxConcurrentConnections = 80;
            o.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(8);
            o.Limits.KeepAliveTimeout = TimeSpan.FromSeconds(15);
            o.AddServerHeader = false;
            if (loopback) o.Listen(IPAddress.Loopback, port, l => l.UseHttps(certificate));
            else o.ListenAnyIP(port, l => l.UseHttps(certificate));
        });
        builder.Services.AddRouting();
        builder.Services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = 429;
            foreach (var route in new[] { "entry", "game" })
                options.AddPolicy(route, ctx => RateLimitPartition.GetFixedWindowLimiter(
                    ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    _ => new FixedWindowRateLimiterOptions
                    {
                        Window = TimeSpan.FromSeconds(10), PermitLimit = route == "entry" ? 30 : 500
                    }));
        });
        app = builder.Build();
        app.UseRouting();
        app.UseRateLimiter();
        app.Use(async (context, next) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            try { await next(); }
            catch (RuleError e)
            {
                context.Response.StatusCode = e.Status;
                await context.Response.WriteAsJsonAsync(new Problem(e.Message));
            }
        });
        app.MapPost("/enter", (Entry entry) =>
        {
            if (entry.Code is null || entry.Map != null) throw new RuleError("Нужно приглашение.");
            rooms.Sweep();
            var joined = rooms.Enter(entry);
            return joined with { Board = MapTransfer.ForPeer(joined.Board) };
        }).RequireRateLimiting("entry");
        app.MapPost("/command", (Command command, HttpRequest http) =>
        {
            var auth = http.Headers.Authorization.ToString();
            var board = rooms.Execute(auth.StartsWith("Bearer ") ? auth[7..] : "", command);
            return board is null ? Results.NoContent() : Results.Ok(MapTransfer.ForPeer(board, command.AcceptMap));
        }).RequireRateLimiting("game");
    }

    public Task StartAsync() => app.StartAsync();

    public Board Send(Command command)
    {
        rooms.Sweep();
        return rooms.Execute(Owner.Token, command)!;
    }

    public async ValueTask DisposeAsync()
    {
        try { await app.StopAsync(TimeSpan.FromSeconds(2)); }
        finally
        {
            try { await app.DisposeAsync(); }
            finally { certificate.Dispose(); }
        }
    }
}
