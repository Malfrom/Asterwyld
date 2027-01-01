using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Asterwyld;

public sealed record Invite(IPAddress Address, string Code, string Pin)
{
    public const int Port = 5187;
    public static string Fingerprint(X509Certificate certificate) =>
        Convert.ToBase64String(certificate.GetCertHash(HashAlgorithmName.SHA256))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public override string ToString() => $"RH1/{Address}/{Code}/{Pin}";

    public static Invite Parse(string text)
    {
        var parts = text.Trim().Split('/');
        if (parts.Length != 4 || parts[0] != "RH1" ||
            !IPAddress.TryParse(parts[1], out var ip) || ip.ToString() != parts[1] ||
            !Regex.IsMatch(parts[2], "^[A-Z2-9]{8}$") || !Regex.IsMatch(parts[3], "^[a-zA-Z0-9_-]{43}$"))
            throw new FormatException("Вставьте приглашение целиком, начиная с RH1/.");
        return new Invite(ip, parts[2], parts[3]);
    }
}

public sealed class GuestConnection : IDisposable
{
    private readonly HttpClient http;
    private readonly Invite invite;
    private string? token;
    private Guid memberId;

    public GuestConnection(Invite invite, int port = Invite.Port)
    {
        this.invite = invite;
        var handler = new HttpClientHandler
        {
            UseProxy = false, AllowAutoRedirect = false, UseCookies = false,
            ServerCertificateCustomValidationCallback = (_, cert, _, _) =>
                cert != null && Invite.Fingerprint(cert) == invite.Pin
        };
        http = new HttpClient(handler)
        {
            BaseAddress = new UriBuilder("https", invite.Address.ToString(), port).Uri,
            Timeout = TimeSpan.FromSeconds(5),
            MaxResponseContentBufferSize = 32768
        };
    }

    public async Task<Welcome> Join(string name)
    {
        var welcome = await Post<Welcome>("enter", new Entry(name, invite.Code, "", Catalog.Protocol));
        if (welcome?.Token is not { Length: 64 } || !welcome.Token.All(char.IsAsciiHexDigit) ||
            welcome.Board.Phase != "lobby" ||
            !welcome.Board.Members.Any(p => p.Id == welcome.Id && p.Name == name.Trim()))
            throw new InvalidDataException();
        memberId = welcome.Id;
        token = welcome.Token;
        return welcome;
    }

    public Task<Board?> Send(Command command) => Post<Board>("command", command);

    private async Task<T?> Post<T>(string path, object payload)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(payload) };
        if (token != null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var response = await http.SendAsync(request);
        if (response.StatusCode == HttpStatusCode.NoContent && payload is Command { Action: "leave" }) return default;
        if (response.StatusCode == HttpStatusCode.TooManyRequests) throw new RuleError("Слишком много попыток. Подождите 10 секунд.");
        if (!response.IsSuccessStatusCode)
        {
            var problem = await ReadResponse<Problem>(response.Content);
            if (string.IsNullOrWhiteSpace(problem.Error) || !ValidMessage(problem.Error))
                throw new InvalidDataException();
            throw new RuleError(problem.Error, (int)response.StatusCode);
        }
        var result = await ReadResponse<T>(response.Content);
        if (result is Welcome welcome) ValidateBoard(welcome.Board, welcome.Id, invite.Code);
        else if (result is Board board) ValidateBoard(board, memberId, invite.Code);
        else throw new InvalidDataException();
        return result;
    }

    private static async Task<T> ReadResponse<T>(HttpContent content)
    {
        try { return await content.ReadFromJsonAsync<T>() ?? throw new InvalidDataException(); }
        catch (JsonException e) { throw new InvalidDataException("Некорректный ответ комнаты.", e); }
    }

    private static bool ValidMessage(string? text) =>
        text is { Length: <= 256 } && !text.Any(char.IsControl);

    public static void ValidateBoard(Board? board, Guid guestId, string code, bool allowBastion = false)
    {
        if (board == null || board.Code != code || board.Revision < 1 || Catalog.Find(board.Game) is not { } game ||
            board.Members is not { Length: >= 2 } || board.Members.Length > game.Maximum || !ValidMessage(board.Message) ||
            board.Turn < 0 || board.Turn >= board.Members.Length || board.Cards is not { Length: 12 } ||
            board.Cards.Any(i => i is < 0 or > 6) || board.Remaining is < 0 or > 999 ||
            board.Phase is not ("lobby" or "play" or "end" or "reveal"))
            throw new InvalidDataException();

        if (board.Lineup is { } lineup)
        {
            if (!allowBastion || board.Game != "bastion" || board.Phase != "play" ||
                lineup.Revision < 1 || lineup.Members is not { Length: >= 2 and <= Catalog.Limit } ||
                board.Revision - lineup.Revision != lineup.Members.Length - board.Members.Length ||
                lineup.Members[0] != board.Members[0])
                throw new InvalidDataException();
            ValidateMembers(lineup.Members);
            if (lineup.Members.Any(m => m.Ready) ||
                !lineup.Members.Where(m => board.Members.Contains(m)).SequenceEqual(board.Members))
                throw new InvalidDataException();
        }
        ValidateMembers(board.Members);
        if (!board.Members.Any(m => m.Id == guestId) || board.Members[0].Id == guestId)
            throw new InvalidDataException();
        if (board.Game == "bastion" && (!allowBastion || board.Phase is not ("lobby" or "play") ||
            board.Map != null || board.Offer != null || board.Position != 0 || board.Collected != 0 ||
            board.Cleared != "" || board.Turn != 0 || board.Remaining != 0 || board.Cards.Any(c => c != 0) ||
            board.Members[0].Ready || (board.Phase == "play" && board.Members.Any(m => m.Ready))))
            throw new InvalidDataException();
    }

    private static void ValidateMembers(Member[] members)
    {
        var ids = new HashSet<Guid>();
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var member in members)
        {
            if (member == null || member.Id == Guid.Empty || !ids.Add(member.Id) ||
                !Catalog.Heroes.Contains(member.Hero) ||
                member.Name is not { Length: >= 1 and <= 18 } || member.Name.EndsWith(' ') ||
                !Regex.IsMatch(member.Name, @"\A[\p{L}\p{Nd}_-][\p{L}\p{Nd}_ -]{0,17}\z") ||
                !names.Add(member.Name))
                throw new InvalidDataException();
        }
    }

    public void Dispose() => http.Dispose();
}
