using System.Text;
using System.Text.RegularExpressions;
using Epic.OnlineServices;
using Epic.OnlineServices.Lobby;
using Epic.OnlineServices.Platform;

namespace RuneHall;

// All calls and EOS platform ticks run on the same dispatcher.
public sealed class EosLobby : IAsyncDisposable
{
    private readonly LobbyInterface api;
    private readonly ProductUserId local;
    private ProductUserId? owner;
    private string? joinedId;
    private bool isHost;
    private Task? opening, closing;

    public EosLobby(PlatformInterface platform, ProductUserId local)
    {
        api = platform.GetLobbyInterface() ?? throw new RuleError("Сервис комнат EOS недоступен.");
        this.local = local;
    }

    public ProductUserId Owner => owner ?? throw new RuleError("Комната EOS не открыта.");

    public Task Open(string code, bool hosting)
    {
        if (opening != null || closing != null)
            throw new RuleError("Для подключения к другой комнате создайте новое соединение.");

        code = code?.Trim().ToUpperInvariant() ?? "";
        if (!Regex.IsMatch(code, @"\A[A-Z2-9]{8}\z"))
            throw new RuleError("Код комнаты должен содержать 8 символов. Допустимы A–Z и 2–9.");

        // A fixed namespace and the eight ASCII characters give a 32-digit hex ID.
        var id = Convert.ToHexStringLower(Encoding.ASCII.GetBytes("RuneHall" + code));
        return opening = OpenCore(id, hosting);
    }

    private async Task OpenCore(string id, bool hosting)
    {
        var done = new TaskCompletionSource<Result>(TaskCreationOptions.RunContinuationsAsynchronously);
        if (hosting)
        {
            var options = new CreateLobbyOptions
            {
                LobbyId = id,
                BucketId = "RuneHall",
                LocalUserId = local,
                MaxLobbyMembers = Catalog.Limit,
                PermissionLevel = LobbyPermissionLevel.Joinviapresence,
                EnableJoinById = true,
                AllowInvites = false,
                DisableHostMigration = true,
                PresenceEnabled = false,
                EnableRTCRoom = false
            };
            api.CreateLobby(ref options, null, (ref CreateLobbyCallbackInfo info) => done.TrySetResult(info.ResultCode));
        }
        else
        {
            var options = new JoinLobbyByIdOptions
            {
                LobbyId = id,
                LocalUserId = local,
                PresenceEnabled = false,
                RTCRoomJoinActionType = LobbyRTCRoomJoinActionType.ManualJoin
            };
            api.JoinLobbyById(ref options, null, (ref JoinLobbyByIdCallbackInfo info) => done.TrySetResult(info.ResultCode));
        }

        var result = await done.Task;
        if (result != Result.Success)
            throw Failure(result, hosting ? "создать комнату" : "войти в комнату");

        joinedId = id;
        isHost = hosting;
        var currentOwner = ReadMembership(local);
        if (currentOwner == null || !currentOwner.IsValid() || (currentOwner == local) != hosting)
        {
            await Disconnect();
            throw new RuleError("Не удалось подтвердить владельца комнаты EOS. Подключитесь заново.");
        }
        owner = currentOwner;
    }

    public bool Contains(ProductUserId peer) =>
        closing == null && owner != null && peer != null && ReadMembership(peer) == owner;

    // A details handle is a snapshot. Refresh it from the local cache for each check.
    private ProductUserId? ReadMembership(ProductUserId peer)
    {
        if (joinedId == null) return null;
        var options = new CopyLobbyDetailsHandleOptions { LocalUserId = local, LobbyId = joinedId };
        if (api.CopyLobbyDetailsHandle(ref options, out var details) != Result.Success || details == null)
            return null;
        try
        {
            var countOptions = new LobbyDetailsGetMemberCountOptions();
            var count = details.GetMemberCount(ref countOptions);
            bool hasLocal = false, hasPeer = false;
            for (uint i = 0; i < count; i++)
            {
                var memberOptions = new LobbyDetailsGetMemberByIndexOptions { MemberIndex = i };
                var member = details.GetMemberByIndex(ref memberOptions);
                hasLocal |= member == local;
                hasPeer |= member == peer;
                if (hasLocal && hasPeer)
                {
                    var ownerOptions = new LobbyDetailsGetLobbyOwnerOptions();
                    return details.GetLobbyOwner(ref ownerOptions);
                }
            }
            return null;
        }
        finally { details.Release(); }
    }

    public ValueTask DisposeAsync() => new(closing ??= CloseCore());

    private async Task CloseCore()
    {
        if (opening != null)
        {
            try { await opening; }
            catch (RuleError) when (joinedId == null) { return; }
        }
        await Disconnect();
    }

    private async Task Disconnect()
    {
        if (joinedId == null) return;
        owner = null;
        var done = new TaskCompletionSource<Result>(TaskCreationOptions.RunContinuationsAsynchronously);
        if (isHost)
        {
            var options = new DestroyLobbyOptions { LocalUserId = local, LobbyId = joinedId };
            api.DestroyLobby(ref options, null, (ref DestroyLobbyCallbackInfo info) => done.TrySetResult(info.ResultCode));
        }
        else
        {
            var options = new LeaveLobbyOptions { LocalUserId = local, LobbyId = joinedId };
            api.LeaveLobby(ref options, null, (ref LeaveLobbyCallbackInfo info) => done.TrySetResult(info.ResultCode));
        }
        var result = await done.Task;
        joinedId = null;
        if (result is not (Result.Success or Result.NotFound or Result.LobbyInvalidSession))
            throw Failure(result, isHost ? "закрыть комнату" : "выйти из комнаты");
    }

    private static RuleError Failure(Result result, string action) => new(result switch
    {
        Result.NotFound or Result.LobbyInvalidSession => "Комната не найдена. Проверьте код и убедитесь, что ведущий в сети.",
        Result.LobbyLobbyAlreadyExists => "Этот код уже занят. Создайте комнату заново.",
        Result.LobbyTooManyPlayers => "В комнате нет свободных мест.",
        Result.LobbyNoPermission or Result.AccessDenied or Result.MissingPermissions =>
            $"EOS не разрешил {action}. Проверьте права доступа к лобби.",
        Result.NoConnection or Result.TimedOut => "Нет ответа от EOS. Проверьте подключение к интернету.",
        Result.TooManyRequests => "Слишком много запросов к EOS. Попробуйте позже.",
        _ => $"Не удалось {action} (EOS {result})."
    });
}
