using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using Microsoft.AspNetCore.StaticFiles;

Console.OutputEncoding = Encoding.UTF8;
string usage = $"{Path.GetFileName(Environment.ProcessPath)} [--lan] [--port 47831] [--no-open]";
int port = 47831;
bool lan = false, open = Environment.UserInteractive && !Console.IsInputRedirected;
for (var i = 0; i < args.Length; i++)
{
    switch (args[i])
    {
        case "--lan": lan = true; break;
        case "--no-open": open = false; break;
        case "--port" when i + 1 < args.Length && int.TryParse(args[++i], out port) && port is >= 1 and <= 65535: break;
        case "--help": Console.WriteLine(usage); return 0;
        default: Console.Error.WriteLine(usage); return 2;
    }
}

var hosts = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
var addresses = new List<string>();
void Register(string host)
{
    var authority = port == 80 ? host : $"{host}:{port}";
    if (hosts.Add(authority)) addresses.Add($"http://{authority}/");
}
Register("127.0.0.1");
if (lan)
{
    foreach (var adapter in NetworkInterface.GetAllNetworkInterfaces())
    {
        if (adapter.OperationalStatus != OperationalStatus.Up || adapter.NetworkInterfaceType == NetworkInterfaceType.Loopback)
            continue;
        foreach (var nic in adapter.GetIPProperties().UnicastAddresses)
            if (nic.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(nic.Address))
                Register(nic.Address.ToString());
    }
}
Register("localhost");

var builder = WebApplication.CreateEmptyBuilder(new WebApplicationOptions
{
    ApplicationName = typeof(Program).Assembly.GetName().Name,
    ContentRootPath = AppContext.BaseDirectory
});
builder.Host.UseConsoleLifetime();
builder.WebHost.UseKestrelCore().ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    options.Limits.MaxConcurrentConnections = 128;
    options.Limits.MaxConcurrentUpgradedConnections = 64;
    options.Limits.MaxRequestBodySize = 0;
    options.Limits.MaxRequestHeadersTotalSize = 16384;
    options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(10);
    options.Listen(lan ? IPAddress.Any : IPAddress.Loopback, port);
});

var assembly = Assembly.GetExecutingAssembly();
var content = assembly.GetManifestResourceNames()
    .Where(name => name.StartsWith("web/", StringComparison.Ordinal))
    .ToDictionary(name => name[3..].Replace('\\', '/'), name => name, StringComparer.Ordinal);
var types = new FileExtensionContentTypeProvider();
types.Mappings[".mjs"] = "text/javascript";
var relay = new Relay();
await using var app = builder.Build();
app.UseWebSockets(new WebSocketOptions
{
    KeepAliveInterval = TimeSpan.FromSeconds(10),
    KeepAliveTimeout = TimeSpan.FromSeconds(10)
});
app.Run(async context =>
{
    var request = context.Request;
    var response = context.Response;
    var authority = request.Host.Value;
    if (authority == null || !hosts.Contains(authority) || !HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method))
    {
        response.StatusCode = 400;
        return;
    }
    response.Headers.CacheControl = "no-store";
    response.Headers.XContentTypeOptions = "nosniff";
    response.Headers.XFrameOptions = "DENY";
    response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";

    var path = request.Path.Value;
    if (path == "/ws")
    {
        if (!context.WebSockets.IsWebSocketRequest ||
            !string.Equals(request.Headers.Origin.ToString(), $"http://{authority}", StringComparison.OrdinalIgnoreCase))
        {
            response.StatusCode = 403;
            return;
        }
        using var socket = await context.WebSockets.AcceptWebSocketAsync();
        await relay.Run(socket, context.RequestAborted, app.Lifetime.ApplicationStopping);
        return;
    }

    var key = path == "/" ? "/index.html" : path;
    if (key == null || !content.TryGetValue(key, out var resource))
    {
        response.StatusCode = 404;
        return;
    }
    await using var stream = assembly.GetManifestResourceStream(resource)!;
    response.ContentType = types.TryGetContentType(key, out var mime) ? mime : "application/octet-stream";
    response.ContentLength = stream.Length;
    if (HttpMethods.IsGet(request.Method)) await stream.CopyToAsync(response.Body, context.RequestAborted);
});

try
{
    await app.StartAsync();
}
catch (IOException)
{
    Console.Error.WriteLine($"Не удалось открыть порт {port}. Задайте другой порт через --port.");
    return 1;
}
Console.WriteLine($"Asterwyld · {addresses[0]}");
if (lan)
{
    Console.WriteLine("Доступ открыт в локальной сети. Передайте друзьям адрес и код комнаты.");
    foreach (var address in addresses.Skip(1).SkipLast(1)) Console.WriteLine(address);
}
Console.WriteLine("Оставьте это окно открытым на время игры. Для выхода нажмите Ctrl+C.");
if (open)
{
    try { Process.Start(new ProcessStartInfo(addresses[0]) { UseShellExecute = true }); }
    catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
    {
        Console.WriteLine("Откройте адрес в браузере.");
    }
}
await app.WaitForShutdownAsync();
return 0;
