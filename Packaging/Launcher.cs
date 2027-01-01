using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Asterwyld;

[assembly: AssemblyTitle("Asterwyld Launcher")]
[assembly: AssemblyCompany("Malfrom")]
[assembly: AssemblyProduct("Asterwyld")]
[assembly: AssemblyVersion("0.4.12.0")]

internal sealed class ReleaseInfo
{
    public string tag_name { get; set; }
    public bool draft { get; set; }
    public bool prerelease { get; set; }
    public Asset[] assets { get; set; }
    public sealed class Asset
    {
        public string name { get; set; }
        public string digest { get; set; }
        public string browser_download_url { get; set; }
        public long size { get; set; }
    }
}

internal static class Updater
{
    private const string Assets = ReleaseChannel.Assets;
    private static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    private static readonly string BaseGame = Path.Combine(Root, "Game", "Asterwyld.exe");
    private static readonly string Updates = Path.Combine(Root, "Update");
    private static readonly string Updated = Path.Combine(Updates, "Asterwyld.exe");
    private static readonly string Manifest = Path.Combine(Updates, "sha256.txt");
    private static readonly HttpClient Http = CreateClient();

    private static HttpClient CreateClient()
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
        client.DefaultRequestHeaders.UserAgent.ParseAdd("AsterwyldLauncher/0.4.12");
        client.Timeout = TimeSpan.FromMinutes(5);
        client.MaxResponseContentBufferSize = 1024 * 1024;
        return client;
    }

    private static bool Matches(string path, string digest)
    {
        if (!File.Exists(path) || digest == null || !Regex.IsMatch(digest, @"\A[a-fA-F0-9]{64}\z")) return false;
        using (var file = File.OpenRead(path))
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(file)).Replace("-", "")
                .Equals(digest, StringComparison.OrdinalIgnoreCase);
    }

    private static Version VersionOf(string file)
    {
        var v = FileVersionInfo.GetVersionInfo(file);
        return new Version(v.FileMajorPart, v.FileMinorPart, v.FileBuildPart);
    }

    private static string Local()
    {
        string game = null;
        try { if (Matches(BaseGame, Bundle.Digest)) game = BaseGame; }
        catch (IOException) { }
        try
        {
            if (File.Exists(Manifest) && new FileInfo(Manifest).Length <= 100 &&
                Matches(Updated, File.ReadAllText(Manifest).Trim()) &&
                (game == null || VersionOf(Updated) >= VersionOf(game))) game = Updated;
        }
        catch (IOException) { }
        return game;
    }

    private static async Task<HttpResponseMessage> AssetResponse(string url, CancellationToken token, bool manifest = false)
    {
        var uri = new Uri(url);
        for (int i = 0; i < 5; i++)
        {
            if (uri.Scheme != "https" || !uri.IsDefaultPort || uri.UserInfo.Length != 0 ||
                !(uri.Host == "github.com" || uri.Host == "release-assets.githubusercontent.com" ||
                  uri.Host == "objects.githubusercontent.com" || uri.Host == "github-releases.githubusercontent.com"))
                throw new InvalidDataException();
            var response = await Http.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, token);
            if (response.StatusCode == HttpStatusCode.OK || (manifest && response.StatusCode == HttpStatusCode.NotFound))
                return response;
            using (response)
            {
                if ((int)response.StatusCode < 300 || (int)response.StatusCode >= 400 ||
                    response.Headers.Location == null) throw new InvalidDataException();
                uri = new Uri(uri, response.Headers.Location);
            }
        }
        throw new InvalidDataException();
    }

    private static async Task<ReleaseInfo> ReadRelease(string tag, CancellationToken token)
    {
        using (var response = await AssetResponse(Assets + tag + "/Asterwyld.json",token,true))
        {
            if (response.StatusCode == HttpStatusCode.OK)
            {
                using (var input = await response.Content.ReadAsStreamAsync())
                {
                    var bytes = new byte[4097];
                    int count = 0;
                    while (count < bytes.Length)
                    {
                        int n = await input.ReadAsync(bytes,count,bytes.Length-count,token);
                        if (n == 0) break;
                        count += n;
                    }
                    if (count == bytes.Length) throw new InvalidDataException();
                    var json = System.Text.Encoding.UTF8.GetString(bytes,0,count);
                    return new JavaScriptSerializer().Deserialize<ReleaseInfo>(json);
                }
            }
        }
        // Compatibility with releases published before the manifest was introduced.
        using (var legacy = await Http.GetAsync("https://api.github.com/repos/Malfrom/Asterwyld/releases/latest",token))
        {
            legacy.EnsureSuccessStatusCode();
            return new JavaScriptSerializer().Deserialize<ReleaseInfo>(await legacy.Content.ReadAsStringAsync());
        }
    }

    private static void Replace(string temporary, string target)
    {
        if (File.Exists(target)) File.Replace(temporary, target, null);
        else File.Move(temporary, target);
    }

    internal static async Task<string> Prepare(Action<string,int> progress, CancellationToken token,
        bool offline = false, bool strict = false)
    {
        progress("Проверяем файлы игры…", -1);
        string current = await Task.Run(() => Local(), token);
        if (offline) return current;
        string part = Path.Combine(Updates, "Asterwyld.part");
        string info = Manifest + ".part";
        try
        {
            progress("Проверяем обновления…", -1);
            ReleaseInfo release;
            Version version;
            using (var timeout = CancellationTokenSource.CreateLinkedTokenSource(token))
            {
                timeout.CancelAfter(TimeSpan.FromSeconds(15));
                version = await ReleaseChannel.LatestVersion(Http,timeout.Token);
                if (current != null && VersionOf(current) > version) return current;
                release = await ReadRelease("v" + version,timeout.Token);
            }
            if (release == null || release.draft || release.prerelease || release.tag_name != "v" + version)
                throw new InvalidDataException();
            var asset = release.assets.Single(a => a.name == "Asterwyld.exe");
            if (asset.browser_download_url != Assets + release.tag_name + "/Asterwyld.exe" ||
                !Regex.IsMatch(asset.digest ?? "", @"\Asha256:[0-9a-f]{64}\z") ||
                asset.size <= 0 || asset.size > 536870912) throw new InvalidDataException();
            var expected = asset.digest.Substring(7);
            if (current != null && VersionOf(current) == version && await Task.Run(() => Matches(current, expected), token))
                return current;

            Directory.CreateDirectory(Updates);
            progress("Загружаем Asterwyld " + version, 0);
            using (var timeout = CancellationTokenSource.CreateLinkedTokenSource(token))
            {
                timeout.CancelAfter(TimeSpan.FromMinutes(8));
                using (var response = await AssetResponse(asset.browser_download_url, timeout.Token))
                using (var stream = await response.Content.ReadAsStreamAsync())
                using (var output = new FileStream(part, FileMode.Create, FileAccess.Write, FileShare.None, 81920, true))
                {
                    var bytes = new byte[81920];
                    int last = -1;
                    while (true)
                    {
                        int n = await stream.ReadAsync(bytes, 0, bytes.Length, timeout.Token);
                        if (n == 0) break;
                        if (output.Length + n > asset.size) throw new InvalidDataException();
                        await output.WriteAsync(bytes, 0, n, timeout.Token);
                        int percent = (int)(100 * output.Length / asset.size);
                        if (last != percent) progress("Загружаем Asterwyld " + version + "   " + percent + "%", last = percent);
                    }
                    if (output.Length != asset.size) throw new InvalidDataException();
                }
            }
            progress("Проверяем загруженную версию…", -1);
            if (!await Task.Run(() => Matches(part, expected), token) || VersionOf(part) != version)
                throw new InvalidDataException();
            token.ThrowIfCancellationRequested();
            File.WriteAllText(info, expected);
            Replace(part, Updated);
            Replace(info, Manifest);
            return Updated;
        }
        catch (Exception) when (!token.IsCancellationRequested && !strict)
        {
            progress("Обновление недоступно. Проверяем локальную копию…", -1);
            await Task.Delay(900, token);
            return await Task.Run(() => Local(), token);
        }
        finally
        {
            try { File.Delete(part); File.Delete(info); } catch (IOException) { }
        }
    }
}

internal sealed class Launcher : Form
{
    private readonly Label status;
    private readonly ProgressBar bar;
    private readonly CancellationTokenSource cancel = new CancellationTokenSource();

    private readonly bool openCatalog;
    private Launcher(bool maps)
    {
        Text = "Asterwyld";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        MaximizeBox = false;
        AutoScaleDimensions = new SizeF(96,96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(480, 190);
        BackColor = Color.FromArgb(8, 24, 42);
        var title = new Label { Text = "Asterwyld", Location = new Point(28, 22), AutoSize = true,
            Font = new Font("Georgia", 28), ForeColor = Color.FromArgb(242,211,155) };
        Controls.Add(title);
        AddWindowButton("\uE921", "Свернуть", 88, Color.FromArgb(33,63,83),
            () => WindowState = FormWindowState.Minimized);
        AddWindowButton("\uE8BB", "Закрыть", 46, Color.FromArgb(153,49,56), Close);
        openCatalog = maps;
        status = new Label { Location = new Point(32, 90), Size = new Size(420, 50),
            Font = new Font("Segoe UI", 11), ForeColor = Color.WhiteSmoke };
        bar = new ProgressBar { Location = new Point(34, 145), Size = new Size(410, 8) };
        Controls.Add(status);
        Controls.Add(bar);
        MouseDown += MoveSplash;
        title.MouseDown += MoveSplash;
        status.MouseDown += MoveSplash;
        FormClosing += (s,e) => cancel.Cancel();
        Shown += Start;
    }

    private void AddWindowButton(string glyph, string name, int inset, Color hover, Action action)
    {
        var button = new Button {
            Text = glyph, AccessibleName = name, FlatStyle = FlatStyle.Flat,
            Font = new Font("Segoe MDL2 Assets", 11), ForeColor = Color.WhiteSmoke,
            BackColor = BackColor, Cursor = Cursors.Hand, Size = new Size(38,34),
            Location = new Point(ClientSize.Width-inset,8), Anchor = AnchorStyles.Top | AnchorStyles.Right
        };
        button.FlatAppearance.BorderSize = 0;
        button.FlatAppearance.MouseOverBackColor = hover;
        button.Click += (_,_) => action();
        Controls.Add(button);
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessage(IntPtr hwnd, int message, IntPtr wParam, IntPtr lParam);

    private void MoveSplash(object sender, MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) return;
        const int WmNcLButtonDown = 0x00A1, HtCaption = 2;
        var control = (Control)sender;
        var point = control.PointToScreen(e.Location);
        control.Capture = false;
        SendMessage(Handle,WmNcLButtonDown,(IntPtr)HtCaption,(IntPtr)((point.Y << 16) | (point.X & 0xffff)));
    }

    private async void Start(object sender, EventArgs args)
    {
        try
        {
            var game = await Updater.Prepare((text, value) =>
            {
                if (IsDisposed) return;
                status.Text = text;
                bar.Style = value < 0 ? ProgressBarStyle.Marquee : ProgressBarStyle.Continuous;
                if (value >= 0) bar.Value = value;
            }, cancel.Token);
            cancel.Token.ThrowIfCancellationRequested();
            if (game == null) throw new InvalidDataException();
            Process.Start(new ProcessStartInfo(game, openCatalog ? "--maps" : "") { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(game) });
        }
        catch (Exception)
        {
            if (!cancel.IsCancellationRequested)
                MessageBox.Show(this, "Не удалось запустить проверенную копию Asterwyld. Проверьте подключение и свободное место или повторите установку.",
                    "Asterwyld", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        finally { if (!IsDisposed) Close(); }
    }

    [STAThread]
    public static int Main(string[] args)
    {
        bool acquired;
        using (var guard = new Mutex(true, @"Local\Asterwyld.Updater", out acquired))
        {
            if (!acquired) return 2;
            if (args.Length == 1 && (args[0] == "--check-only" || args[0] == "--offline-check"))
            {
                try
                {
                    return Updater.Prepare((_,__) => { }, CancellationToken.None, args[0] == "--offline-check", true)
                        .GetAwaiter().GetResult() == null ? 3 : 0;
                }
                catch (Exception) { return 4; }
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Launcher(args.Length == 1 && args[0] == "--maps"));
            return 0;
        }
    }
}
