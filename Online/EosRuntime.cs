using Epic.OnlineServices;
using Epic.OnlineServices.Connect;
using Epic.OnlineServices.Platform;

namespace Asterwyld;

// One instance per process. Login, Tick and Dispose run on the WPF dispatcher.
public sealed class EosRuntime : IDisposable
{
    private readonly ConnectInterface connect;
    private readonly ulong expiration;
    private readonly CancellationTokenSource lifetime = new();
    private ProductUserId? local;
    private Task pending = Task.CompletedTask;
    private string displayName = "";
    private long refreshAt = long.MaxValue;
    private bool disposed;

    public PlatformInterface Platform { get; }
    public ProductUserId Local => local ?? throw new RuleError("Сначала войдите в сеть Asterwyld.");

    public EosRuntime(EosConfig config)
    {
        var init = new InitializeOptions
        {
            ProductName = "Asterwyld",
            ProductVersion = typeof(EosRuntime).Assembly.GetName().Version!.ToString(3)
        };
        Result result;
        try { result = PlatformInterface.Initialize(ref init); }
        catch (Exception ex) when (ex is DllNotFoundException or BadImageFormatException or EntryPointNotFoundException)
        {
            throw new RuleError("Не удалось загрузить библиотеку EOS для Windows x64. Скачайте Asterwyld заново.");
        }
        if (result != Result.Success) throw new RuleError($"Не удалось запустить EOS ({result}).");

        try
        {
            var options = new WindowsOptions
            {
                ProductId = config.ProductId,
                SandboxId = config.SandboxId,
                DeploymentId = config.DeploymentId,
                ClientCredentials = new ClientCredentials { ClientId = config.ClientId, ClientSecret = config.ClientSecret },
                Flags = PlatformFlags.DisableOverlay
            };
            Platform = PlatformInterface.Create(ref options)
                ?? throw new RuleError("Не удалось создать платформу EOS. Проверьте настройки подключения.");
            connect = Platform.GetConnectInterface() ?? throw new RuleError("Служба EOS Connect недоступна.");
            var notify = new AddNotifyAuthExpirationOptions();
            expiration = connect.AddNotifyAuthExpiration(ref notify, null, (ref AuthExpirationCallbackInfo info) =>
            {
                if (!disposed && info.LocalUserId == local) refreshAt = Environment.TickCount64;
            });
            if (expiration == Common.INVALID_NOTIFICATIONID)
                throw new RuleError("Не удалось включить продление сеанса EOS.");
        }
        catch
        {
            Platform?.Release();
            PlatformInterface.Shutdown();
            throw;
        }
    }

    public Task Login(string name)
    {
        if (disposed) throw new RuleError("Служба EOS остановлена.");
        if (!pending.IsCompleted) return pending;
        name = name.Trim();
        if (name.Length is < 1 or > 18 || name.Contains('\0'))
            throw new RuleError("Введите имя от 1 до 18 символов.");
        if (local != null && displayName == name && refreshAt == long.MaxValue &&
            connect.GetLoginStatus(local) == LoginStatus.LoggedIn)
            return Task.CompletedTask;
        return pending = Authenticate(name);
    }

    private async Task Authenticate(string name)
    {
        var token = lifetime.Token;
        if (local == null)
        {
            var device = new CreateDeviceIdOptions { DeviceModel = "PC Windows" };
            var ready = new TaskCompletionSource<Result>(TaskCreationOptions.RunContinuationsAsynchronously);
            connect.CreateDeviceId(ref device, null, (ref CreateDeviceIdCallbackInfo info) =>
            {
                if (info.ResultCode.IsOperationComplete()) ready.TrySetResult(info.ResultCode);
            });
            var result = await ready.Task.WaitAsync(token);
            token.ThrowIfCancellationRequested();
            if (result is not (Result.Success or Result.DuplicateNotAllowed))
                throw new RuleError($"Не удалось получить идентификатор устройства EOS ({result}).");
        }

        var login = new LoginOptions
        {
            Credentials = new Credentials { Type = ExternalCredentialType.DeviceidAccessToken },
            UserLoginInfo = new UserLoginInfo { DisplayName = name }
        };
        var signedIn = new TaskCompletionSource<LoginCallbackInfo>(TaskCreationOptions.RunContinuationsAsynchronously);
        connect.Login(ref login, null, (ref LoginCallbackInfo info) =>
        {
            if (info.ResultCode.IsOperationComplete()) signedIn.TrySetResult(info);
        });
        var response = await signedIn.Task.WaitAsync(token);
        token.ThrowIfCancellationRequested();
        var id = response.LocalUserId;
        if (local == null && response.ResultCode == Result.InvalidUser && response.ContinuanceToken != null)
        {
            var create = new CreateUserOptions { ContinuanceToken = response.ContinuanceToken };
            var created = new TaskCompletionSource<CreateUserCallbackInfo>(TaskCreationOptions.RunContinuationsAsynchronously);
            connect.CreateUser(ref create, null, (ref CreateUserCallbackInfo info) =>
            {
                if (info.ResultCode.IsOperationComplete()) created.TrySetResult(info);
            });
            var user = await created.Task.WaitAsync(token);
            token.ThrowIfCancellationRequested();
            if (user.ResultCode != Result.Success)
                throw new RuleError($"Не удалось создать гостевой профиль EOS ({user.ResultCode}).");
            id = user.LocalUserId;
        }
        else if (response.ResultCode != Result.Success)
            throw new RuleError(response.ResultCode is Result.NoConnection or Result.TimedOut
                ? "Нет связи с EOS. Проверьте подключение к интернету и повторите вход."
                : $"Не удалось войти в EOS ({response.ResultCode}).");

        if (id == null || !id.IsValid() || (local != null && id != local))
            throw new RuleError("Не удалось подтвердить гостевой профиль EOS.");
        local = id;
        displayName = name;
        refreshAt = long.MaxValue;
    }

    public void Tick()
    {
        if (disposed) return;
        Platform.Tick();
        if (local != null && pending.IsCompleted && Environment.TickCount64 >= refreshAt)
        {
            refreshAt = long.MaxValue;
            pending = Authenticate(displayName);
            _ = ObserveRefresh(pending);
        }
    }

    private async Task ObserveRefresh(Task refresh)
    {
        try { await refresh; }
        catch (OperationCanceledException) when (disposed) { }
        catch (RuleError)
        {
            if (!disposed && refresh == pending) refreshAt = Environment.TickCount64 + 15_000;
        }
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        lifetime.Cancel();
        lifetime.Dispose();
        connect.RemoveNotifyAuthExpiration(expiration);
        local = null;
        Platform.Release();
        PlatformInterface.Shutdown();
    }
}
