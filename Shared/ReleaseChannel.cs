// Also compiled into the standalone .NET Framework launcher.
using System;
using System.IO;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Asterwyld;

public static class ReleaseChannel
{
    public const string Releases = "https://github.com/Malfrom/Asterwyld/releases/";
    public const string Latest = Releases + "latest";
    public const string Assets = Releases + "download/";

    // Both clients use a handler with automatic redirects disabled. No HTML or EXE download.
    public static async Task<Version> LatestVersion(HttpClient http, CancellationToken token)
    {
        using var response = await http.GetAsync(Latest,HttpCompletionOption.ResponseHeadersRead,token)
            .ConfigureAwait(false);
        var target = response.Headers.Location;
        if ((int)response.StatusCode is not (301 or 302 or 303 or 307 or 308) || target == null)
            throw new InvalidDataException("Нет ссылки на стабильный релиз.");
        var location = new Uri(new Uri(Latest),target).AbsoluteUri;
        const string prefix = Releases + "tag/v";
        if (!location.StartsWith(prefix,StringComparison.Ordinal)) throw new InvalidDataException();
        string number = location.Substring(prefix.Length);
        if (!Regex.IsMatch(number,@"\A[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}\z") ||
            !Version.TryParse(number,out var version) || version.ToString(3) != number)
            throw new InvalidDataException("Некорректная версия релиза.");
        return version;
    }
}
