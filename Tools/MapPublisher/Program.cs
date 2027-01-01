using Asterwyld;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

if (args is not [var id, var version, var level, var song])
{
    Console.Error.WriteLine("MapPublisher <ID> <1.2.3> <level.asterwyld> <music.wav|music.mp3>");
    return 2;
}

try
{
    if (!MapReleases.ValidId(id) || !AdventureMap.ValidVersion(version))
        throw new RuleError("Проверьте ID и версию карты, например IcePass 1.1.0.");
    var maps = Path.GetFullPath("Maps");
    var folder = Path.Combine(maps,id);
    var target = Path.Combine(folder,version);
    var index = Path.Combine(maps,"catalog.json");
    var history = Path.Combine(folder,"versions.json");
    foreach (var path in new[] { maps, folder, index, history, target })
        if (new FileInfo(path).LinkTarget != null || new DirectoryInfo(path).LinkTarget != null)
            throw new RuleError("Публикация через ссылки запрещена.");
    var catalog = MapReleases.Catalog(File.ReadAllBytes(index));
    var existing = catalog.SingleOrDefault(p => p.Id.Equals(id,StringComparison.OrdinalIgnoreCase));
    if (new FileInfo(level).Length > AdventureMap.MaxBytes) throw new RuleError("Карта больше 16 КБ.");
    var source = AdventureMap.Parse(File.ReadAllBytes(level));
    var project = new MapProject(id,source.Title,"adventure");
    if (existing != null && existing != project) throw new RuleError("ID, название и тип должны совпадать с каталогом.");
    if (existing == null && Directory.Exists(folder)) throw new RuleError("Папка с таким ID уже существует.");
    MapRelease[] releases = existing == null ? [] : MapReleases.History(project,File.ReadAllBytes(history));
    if (Directory.Exists(target) || releases.Any(r => r.Version == version))
        throw new RuleError("Такая версия уже существует. Выберите новый номер.");

    var wav = ConvertSong(song);
    var track = MapTrack.Describe(id,wav);
    var map = source with { Version=version, Music=null, Track=track };
    var json = new JsonSerializerOptions
    {
        WriteIndented = true, NewLine = "\n", PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };
    byte[] Encode<T>(T value) => JsonSerializer.SerializeToUtf8Bytes(value,json);
    var bytes = Encode(map);
    var release = new MapRelease(version,bytes.Length,Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant(),
        track, FieldPreview.From(map));
    release.Read(project,bytes);
    var next = Encode(releases.Prepend(release).OrderByDescending(r => Versions.Stable(r.Version)));
    var nextCatalog = Encode(catalog.Append(project));
    if (next.Length > 256 * 1024 || nextCatalog.Length > 256 * 1024) throw new RuleError("Слишком большой каталог.");
    MapReleases.History(project,next);
    if (existing == null) MapReleases.Catalog(nextCatalog);
    Directory.CreateDirectory(folder);
    var temp = Path.Combine(folder,".prepare-"+Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(temp);
    var staging = Path.Combine(temp,"revision");
    try
    {
        Directory.CreateDirectory(staging);
        File.WriteAllBytes(Path.Combine(staging,"level.asterwyld"),bytes);
        File.WriteAllBytes(Path.Combine(staging,MapTrack.FileName),wav);
        File.WriteAllBytes(Path.Combine(temp,"versions.json"),next);
        if (existing == null) File.WriteAllBytes(Path.Combine(temp,"catalog.json"),nextCatalog);
        Directory.Move(staging,target);
        try
        {
            File.Move(Path.Combine(temp,"versions.json"),history,overwrite:existing != null);
            if (existing == null)
            {
                try { File.Move(Path.Combine(temp,"catalog.json"),index,true); }
                catch { File.Delete(history); throw; }
            }
        }
        catch { Directory.Move(target,staging); throw; }
    }
    finally
    {
        File.Delete(Path.Combine(temp,"catalog.json"));
        File.Delete(Path.Combine(temp,"versions.json"));
        if (Directory.Exists(staging))
        {
            File.Delete(Path.Combine(staging,"level.asterwyld"));
            File.Delete(Path.Combine(staging,"music.wav"));
            Directory.Delete(staging);
        }
        Directory.Delete(temp);
    }
    Console.WriteLine($"Готово: Maps/{id}/{version}/ — {wav.Length:N0} байт музыки.");
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine($"Не удалось подготовить версию. {error.Message}");
    return 1;
}

static byte[] ConvertSong(string path)
{
    if (new FileInfo(path).Length is <= 0 or > 100 * 1024 * 1024) throw new RuleError("Выберите аудиофайл до 100 МиБ.");
    using WaveStream input = Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".wav" => new WaveFileReader(path),
        ".mp3" => new Mp3FileReaderBase(path, format => new AcmMp3FrameDecompressor(format)),
        _ => throw new RuleError("Выберите MP3 или WAV.")
    };
    if (input.WaveFormat.Channels is < 1 or > 2 || input.WaveFormat.SampleRate is < 8000 or > 192000)
        throw new RuleError("Нужна запись моно или стерео с частотой от 8 до 192 кГц.");
    ISampleProvider samples = input.ToSampleProvider();
    if (samples.WaveFormat.Channels == 1) samples = samples.ToStereo();
    if (samples.WaveFormat.SampleRate != MapTrack.SampleRate)
        samples = new WdlResamplingSampleProvider(samples,MapTrack.SampleRate);
    var pcm = samples.ToWaveProvider16();
    var chunk = new byte[16384];
    using var output = new MemoryStream();
    int n;
    while ((n = pcm.Read(chunk,0,chunk.Length)) > 0)
    {
        if (output.Length + n > MapTrack.MaxBytes - MapTrack.HeaderSize)
            throw new RuleError("После преобразования музыка занимает больше 24 МиБ. Сократите запись до 196 секунд.");
        output.Write(chunk,0,n);
    }
    return MapTrack.Wave(output.GetBuffer().AsSpan(0,(int)output.Length));
}
