using System.Text;
using System.Text.RegularExpressions;
using Epic.OnlineServices;
using Epic.OnlineServices.Lobby;
using Epic.OnlineServices.Platform;

namespace Asterwyld;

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

        // The title and all eight ASCII characters give a 34-digit hex override (EOS allows 4–60).
        var id = Convert.ToHexStringLower(Encoding.ASCII.GetBytes("Asterwyld" + code));
        return opening = OpenCore(id, hosting);
    }

    private async Task OpenCore(string id, bool hosting)
    {
        var done = new TaskCompletionSource<Result>(TaskCreationOptions.RunContinuationsAsynchronously);
        Result result;
        if (hosting)
        {
            var options = new CreateLobbyOptions
            {
                LobbyId = id,
                BucketId = "Asterwyld",
                LocalUserId = local,
                MaxLobbyMembers = Catalog.Limit,
                PermissionLevel = LobbyPermissionLevel.Joinviapresence,
                AllowInvites = false,
                DisableHostMigration = true,
                PresenceEnabled = false,
                EnableRTCRoom = false
            };
            api.CreateLobby(ref options, null, (ref CreateLobbyCallbackInfo info) => Complete(done, info.ResultCode));
            result = await done.Task;
        }
        else
        {
            // JoinLobbyById is reserved for native platform invitations. Resolve the exact room instead.
            var details = await Find(id);
            try
            {
                if (closing != null) throw new RuleError("Подключение отменено.");
                var options = new JoinLobbyOptions
                {
                    LobbyDetailsHandle = details,
                    LocalUserId = local,
                    PresenceEnabled = false,
                    RTCRoomJoinActionType = LobbyRTCRoomJoinActionType.ManualJoin
                };
                api.JoinLobby(ref options, null, (ref JoinLobbyCallbackInfo info) => Complete(done, info.ResultCode));
                result = await done.Task;
            }
            finally { details.Release(); }
        }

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

    private static void Complete(TaskCompletionSource<Result> done, Result result)
    {
        if (result.IsOperationComplete()) done.TrySetResult(result);
    }

    internal async Task VerifyDiscovery()
    {
        var id = joinedId ?? throw new InvalidOperationException();
        var details = await Find(id);
        try
        {
            var options = new LobbyDetailsGetLobbyOwnerOptions();
            if (details.GetLobbyOwner(ref options) != Owner)
                throw new RuleError("Поиск по коду вернул другого владельца.");
        }
        finally { details.Release(); }
    }

    private async Task<LobbyDetails> Find(string id)
    {
        const string action = "найти комнату";
        var create = new CreateLobbySearchOptions { MaxResults = 1 };
        var result = api.CreateLobbySearch(ref create, out var search);
        if (result != Result.Success) throw Failure(result, action);
        try
        {
            var filter = new LobbySearchSetLobbyIdOptions { LobbyId = id };
            result = search.SetLobbyId(ref filter);
            if (result != Result.Success) throw Failure(result, action);

            var done = new TaskCompletionSource<Result>(TaskCreationOptions.RunContinuationsAsynchronously);
            var find = new LobbySearchFindOptions { LocalUserId = local };
            search.Find(ref find, null, (ref LobbySearchFindCallbackInfo info) => Complete(done, info.ResultCode));
            result = await done.Task;
            if (result != Result.Success) throw Failure(result, action);

            var count = new LobbySearchGetSearchResultCountOptions();
            if (search.GetSearchResultCount(ref count) == 0) throw Failure(Result.NotFound, action);
            var copy = new LobbySearchCopySearchResultByIndexOptions { LobbyIndex = 0 };
            result = search.CopySearchResultByIndex(ref copy, out var details);
            if (result != Result.Success) throw Failure(result, action);
            return details;
        }
        finally { search.Release(); }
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
            api.DestroyLobby(ref options, null, (ref DestroyLobbyCallbackInfo info) => Complete(done, info.ResultCode));
        }
        else
        {
            var options = new LeaveLobbyOptions { LocalUserId = local, LobbyId = joinedId };
            api.LeaveLobby(ref options, null, (ref LeaveLobbyCallbackInfo info) => Complete(done, info.ResultCode));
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
        Result.LobbySandboxNotAllowed or Result.LobbyUpsertNotAllowed or Result.LobbyNotAllowed or
        Result.LobbyNoPermission or Result.AccessDenied or Result.MissingPermissions =>
            $"EOS не разрешил {action}. Проверьте права доступа к лобби.",
        Result.NoConnection or Result.TimedOut => "Нет ответа от EOS. Проверьте подключение к интернету.",
        Result.TooManyRequests => "Слишком много запросов к EOS. Попробуйте позже.",
        _ => $"Не удалось {action} (EOS {result})."
    });
}
