using NAudio.Wave;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Threading;

namespace Asterwyld;

// One output stream for the loop and all cues. No global or device volume changes.
internal sealed class GameAudio : IWaveProvider, IDisposable
{
    public WaveFormat WaveFormat { get; } = new(32000, 16, 2);
    private readonly Dictionary<Theme,short[]> tracks = new()
    {
        [Theme.Menu] = Load("Stars"), [Theme.IcePass] = Load("IcePass"),
        [Theme.Meadow] = Load("Meadow"), [Theme.Silent] = [0,0]
    };
    private Theme playing = Theme.Menu, requested = Theme.Menu;
    private byte[]? currentData;
    private short[]? custom, active;
    private readonly short[][] cues = [Load("Switch"), Load("Arrival"), Load("Departure")];
    private readonly int[] positions = [-1, -1, -1];
    private readonly object gate = new();
    private readonly WaveOutEvent output = new() { DesiredLatency = 85, NumberOfBuffers = 3 };
    private int cursor;
    private float musicGain, targetMusic, effectsGain;

    private static short[] Load(string name)
    {
        using var resource = typeof(GameAudio).Assembly.GetManifestResourceStream($"Asterwyld.Audio.{name}.wav")
            ?? throw new InvalidDataException(name);
        using var reader = new WaveFileReader(resource);
        var format = reader.WaveFormat;
        if (format.Encoding != WaveFormatEncoding.Pcm || format.SampleRate != 32000 ||
            format.Channels != 2 || format.BitsPerSample != 16 || reader.Length < 4 || reader.Length % 4 != 0)
            throw new InvalidDataException(name);
        var samples = new short[reader.Length / 2];
        reader.ReadExactly(MemoryMarshal.AsBytes(samples.AsSpan()));
        return samples;
    }

    internal void Start()
    {
        output.Init(this);
        output.Play();
    }
    internal void Volume(AudioSettings levels)
    {
        lock (gate)
        {
            targetMusic = levels.Music / 100f;
            effectsGain = levels.Effects / 100f;
            if (effectsGain == 0) Array.Fill(positions, -1);
        }
    }
    internal void Click() => Cue(0);
    internal void Scene(Board? board)
    {
        var theme = Soundtrack.For(board);
        var data = theme == Theme.Custom ? board!.Map!.AudioData : null;
        if (!ReferenceEquals(currentData, data))
        {
            var samples = data == null ? null : MemoryMarshal.Cast<byte,short>(data.AsSpan(MapTrack.HeaderSize)).ToArray();
            lock (gate)
            {
                currentData = data;
                custom = samples;
                requested = theme;
            }
        }
        else lock (gate) requested = theme;
    }
    internal void Lobby(LobbySound changes)
    {
        if (changes.HasFlag(LobbySound.Departure)) Cue(2);
        if (changes.HasFlag(LobbySound.Arrival)) Cue(1);
    }
    private void Cue(int index)
    {
        lock (gate) if (effectsGain > 0) positions[index] = 0;
    }
    public int Read(byte[] buffer, int offset, int count)
    {
        var block = MemoryMarshal.Cast<byte, short>(buffer.AsSpan(offset,count));
        lock (gate)
        {
            var music = active ?? tracks[Theme.Menu];
            var next = requested == Theme.Custom ? custom! : tracks[requested];
            for (int i=0; i<block.Length; ++i)
            {
                // Finish fading the previous track before starting the next one, on a stereo frame boundary.
                if (music != next && musicGain == 0 && (cursor & 1) == 0)
                {
                    playing = requested;
                    active = music = next;
                    cursor = 0;
                }
                float target = music == next ? targetMusic : 0;
                float step = target > musicGain ? 0.000045f : 0.00016f;
                musicGain += Math.Clamp(target - musicGain, -step, step);
                float value = music[cursor++] * musicGain;
                if (cursor == music.Length) cursor = 0;
                for (int j=0; j<positions.Length; ++j)
                {
                    if (positions[j] < 0) continue;
                    value += cues[j][positions[j]++] * effectsGain;
                    if (positions[j] == cues[j].Length) positions[j] = -1;
                }
                block[i] = (short)Math.Clamp(value, short.MinValue, short.MaxValue);
            }
        }
        return count;
    }
    public void Dispose() => output.Dispose();
}

public partial class MainWindow
{
    private GameAudio? audio;
    private readonly string volumeFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Asterwyld", "volume.txt");
    private readonly DispatcherTimer saveVolume = new() { Interval = TimeSpan.FromMilliseconds(350) };
    private long lastClick;

    private AudioSettings Levels => new((int)MusicVolume.Value, (int)EffectsVolume.Value);
    private void ConfigureAudio()
    {
        var saved = AudioSettings.Load(volumeFile);
        MusicVolume.Value = saved.Music;
        EffectsVolume.Value = saved.Effects;
        UpdateVolumes();
        saveVolume.Tick += (_,_) => PersistVolumes();
        MusicVolume.ValueChanged += VolumeChanged;
        EffectsVolume.ValueChanged += VolumeChanged;
        EffectsVolume.AddHandler(Thumb.DragCompletedEvent, new DragCompletedEventHandler((_,_) => audio?.Click()));
        EffectsVolume.PreviewKeyUp += (_, e) =>
        {
            if (e.Key is Key.Left or Key.Right or Key.Up or Key.Down or Key.Home or Key.End) audio?.Click();
        };
        AddHandler(ButtonBase.ClickEvent, new RoutedEventHandler((_,e) =>
        {
            if (e.OriginalSource is Button) PlayClick();
        }), true);
        AddHandler(Keyboard.GotKeyboardFocusEvent, new KeyboardFocusChangedEventHandler((_,e) =>
        {
            if (e.NewFocus is not (Button or Slider or TextBox)) return;
            if (Keyboard.IsKeyDown(Key.Tab) || Keyboard.IsKeyDown(Key.Down) || Keyboard.IsKeyDown(Key.Up) ||
                Keyboard.IsKeyDown(Key.Left) || Keyboard.IsKeyDown(Key.Right)) PlayClick();
        }), true);
        Closed += (_,_) =>
        {
            if (saveVolume.IsEnabled) PersistVolumes();
            audio?.Dispose();
        };
    }
    private void StartAudio()
    {
        try
        {
            audio = new GameAudio();
            audio.Scene(state);
            audio.Volume(Levels);
            audio.Start();
            AudioStatus.Visibility = Visibility.Collapsed;
        }
        catch (Exception)
        {
            audio?.Dispose();
            audio = null;
            AudioStatus.Visibility = Visibility.Visible;
        }
    }
    private void PlayClick()
    {
        long now = Environment.TickCount64;
        if (now - lastClick >= 65) audio?.Click();
        lastClick = now;
    }
    private void UpdateVolumes()
    {
        var v = Levels;
        MusicPercent.Text = $"{v.Music}%";
        EffectsPercent.Text = $"{v.Effects}%";
        AudioToggle.Content = v.Music + v.Effects == 0 ? "\uE74F" : "\uE767";
        audio?.Volume(v);
    }
    private void VolumeChanged(object sender, RoutedPropertyChangedEventArgs<double> args)
    {
        UpdateVolumes();
        saveVolume.Stop();
        saveVolume.Start();
    }
    private void PersistVolumes()
    {
        saveVolume.Stop();
        try { Levels.Save(volumeFile); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        { Notice.Text = "Не удалось сохранить громкость."; }
    }
    private void ToggleAudio(object sender, RoutedEventArgs args)
    {
        if (audio == null) StartAudio();
        SoundPanel.Visibility = SoundPanel.IsVisible ? Visibility.Collapsed : Visibility.Visible;
        if (SoundPanel.IsVisible) MusicVolume.Focus();
    }
}
