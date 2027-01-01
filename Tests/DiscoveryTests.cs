using Asterwyld;
using System.Net;
using System.Net.Http.Headers;
using System.Text;

internal static class DiscoveryTests
{
    private const string Id = "1234567890abcdef1234567890abcdef12345678";
    private static string Packet(string line) => $"{Encoding.ASCII.GetByteCount(line)+4:x4}{line}";
    private static string Advertisement(string refs) => Packet("# service=git-upload-pack\n") + "0000" + refs + "0000";

    private sealed class Endpoint : HttpMessageHandler
    {
        public string Refs = "";
        public string Target = ReleaseChannel.Releases + "tag/v0.4.11";
        public HttpStatusCode Limit = HttpStatusCode.Forbidden;
        public int RestCalls;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            var url = request.RequestUri!;
            if (url.Host == "api.github.com")
            {
                RestCalls++;
                return Task.FromResult(new HttpResponseMessage(Limit));
            }
            if (url.AbsoluteUri == ReleaseChannel.Latest)
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.Found) {
                    Headers = { Location = new Uri(Target,UriKind.RelativeOrAbsolute) }
                });
            if (url.AbsoluteUri != "https://github.com/Malfrom/Asterwyld.git/info/refs?service=git-upload-pack")
                throw new Exception("Unexpected URL");
            var data = new ByteArrayContent(Encoding.ASCII.GetBytes(Refs));
            data.Headers.ContentType = new MediaTypeHeaderValue("application/x-git-upload-pack-advertisement");
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = data });
        }
    }

    private static async Task Reject(Func<Task> test,string label)
    {
        try { await test(); }
        catch (InvalidDataException) { Console.WriteLine("OK discovery " + label); return; }
        throw new Exception(label);
    }

    public static async Task Run()
    {
        var stub = new Endpoint();
        using var http = new HttpClient(stub);
        var other = new string('b',40);
        string main = Packet(Id + " refs/heads/main\n");
        stub.Refs = Advertisement(Packet(other + " HEAD\0symref=HEAD:refs/heads/next\n") +
            Packet(other + " refs/heads/main-dev\n") + main + Packet(other + " refs/tags/main\n"));
        foreach (var status in new[] { HttpStatusCode.Forbidden, HttpStatusCode.TooManyRequests })
        {
            stub.Limit = status;
            if (await GitBranch.MainCommit(http,default) != Id ||
                await ReleaseChannel.LatestVersion(http,default) != new Version(0,4,11) || stub.RestCalls != 0)
                throw new Exception("REST dependency");
            Console.WriteLine($"OK discovery maps and update with REST {(int)status}");
        }
        foreach (var (refs,label) in new[] {
            (Advertisement(Packet(other+" refs/heads/main2\n")), "missing main"),
            (Advertisement(main+main), "ambiguous main"),
            (Advertisement(main)[..^3], "truncated Git response"),
            (Advertisement("ffff"+main), "invalid packet length"),
            (Advertisement(Packet(new string('x',40)+" refs/heads/main\n")), "invalid Git id") })
        {
            stub.Refs = refs;
            await Reject(() => GitBranch.MainCommit(http,default),label);
        }
        foreach (var target in new[] { "https://example.org/releases/tag/v1.2.3",
            "/Malfrom/Other/releases/tag/v1.2.3", "/Malfrom/Asterwyld/releases/tag/v1.2.3-beta",
            "/Malfrom/Asterwyld/releases/tag/v1.2.3/extra" })
        {
            stub.Target = target;
            await Reject(() => ReleaseChannel.LatestVersion(http,default),"invalid release " + target);
        }
    }
}
