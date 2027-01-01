using System.Globalization;
using System.Text;

namespace Asterwyld;

public static class GitBranch
{
    private const string Refs = "https://github.com/Malfrom/Asterwyld.git/info/refs?service=git-upload-pack";

    public static async Task<string> MainCommit(HttpClient http, CancellationToken token)
    {
        using var response = await http.GetAsync(Refs,token);
        response.EnsureSuccessStatusCode();
        if (response.Content.Headers.ContentType?.MediaType != "application/x-git-upload-pack-advertisement")
            throw new InvalidDataException();
        return Parse(await response.Content.ReadAsByteArrayAsync(token));
    }

    // Git smart HTTP v0 advertises refs as length-prefixed pkt-lines. Never resolve a
    // tag, the default HEAD or a similarly named branch in place of refs/heads/main.
    private static string Parse(ReadOnlySpan<byte> data)
    {
        ReadOnlySpan<byte> service = "001e# service=git-upload-pack\n0000"u8;
        if (!data.StartsWith(service)) throw new InvalidDataException();
        data = data[service.Length..];
        string? commit = null;
        while (data.Length >= 4)
        {
            if (!int.TryParse(data[..4],NumberStyles.AllowHexSpecifier,CultureInfo.InvariantCulture,out int size))
                throw new InvalidDataException();
            if (size == 0 && data.Length == 4 && commit != null) return commit;
            if (size < 4 || size > data.Length) throw new InvalidDataException();
            var line = data[4..size];
            data = data[size..];
            int caps = line.IndexOf((byte)0);
            if (caps >= 0) line = line[..caps];
            else if (line.EndsWith("\n"u8)) line = line[..^1];
            if (line.Length < 41 || !line[40..].SequenceEqual(" refs/heads/main"u8)) continue;
            if (commit != null) throw new InvalidDataException();
            commit = Encoding.ASCII.GetString(line[..40]);
            if (!commit.All(char.IsAsciiHexDigit) || commit.All(c => c == '0')) throw new InvalidDataException();
        }
        throw new InvalidDataException("Не удалось определить версию каталога карт.");
    }
}
