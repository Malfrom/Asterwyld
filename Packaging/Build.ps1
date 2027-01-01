param([string]$MakeNsis = "makensis.exe", [switch]$WithEOS)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if ($WithEOS -and !(Test-Path -LiteralPath 'Online/eos.local.json')) {
        throw 'Для сборки EOS нужен локальный файл конфигурации.'
    }
    $mode = $WithEOS.IsPresent.ToString().ToLowerInvariant()
    dotnet publish Client -m:1 -c Release -r win-x64 --self-contained true "-p:EnableEOS=$mode" -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -o dist
    if ($LASTEXITCODE -ne 0) { throw 'Ошибка публикации клиента' }
    $fx = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319'
    $compiler=Join-Path (Split-Path (Get-Command dotnet.exe).Source) "sdk/$(dotnet --version)/Roslyn/bincore/csc.dll"
    $refs=@('mscorlib','System','System.Core','System.Windows.Forms','System.Drawing','System.Web.Extensions','System.Net.Http') | ForEach-Object { "/reference:$fx/$_.dll" }
    $digest=(Get-FileHash -LiteralPath 'dist/Asterwyld.exe').Hash
    $game=Get-Item -LiteralPath 'dist/Asterwyld.exe'
    $tag='v'+([version]$game.VersionInfo.FileVersion).ToString(3)
    $release=[ordered]@{
        tag_name=$tag
        draft=$false
        prerelease=$false
        assets=@([ordered]@{
            name='Asterwyld.exe'
            browser_download_url="https://github.com/Malfrom/Asterwyld/releases/download/$tag/Asterwyld.exe"
            size=$game.Length
            digest='sha256:'+$digest.ToLowerInvariant()
        })
    }
    $release | ConvertTo-Json -Depth 4 -Compress | Set-Content -LiteralPath dist/Asterwyld.json -Encoding ascii
    Set-Content -LiteralPath dist/Bundle.g.cs -Value ('internal static class Bundle { internal const string Digest = "'+$digest+'"; }') -Encoding ascii
    dotnet $compiler /nologo /target:winexe /platform:x64 /deterministic /nostdlib /langversion:latest /codepage:65001 /optimize+ /win32icon:Packaging/Asterwyld.ico /out:dist/AsterwyldLauncher.exe @refs Packaging/Launcher.cs Shared/ReleaseChannel.cs dist/Bundle.g.cs
    if ($LASTEXITCODE -ne 0) {throw 'Ошибка сборки лаунчера'}
    Get-Item dist/AsterwyldLauncher.exe | Select-Object Name,Length
    $nsisOptions = @('/V3','/INPUTCHARSET','UTF8')
    if ($WithEOS) {
        $sdk = if ($env:EosSdkRoot) { $env:EosSdkRoot } else { 'vendor/eos/SDK' }
        $notice = Join-Path (Split-Path (Resolve-Path $sdk).Path) 'ThirdPartyNotices/ThirdPartySoftwareNotice.txt'
        if (!(Test-Path -LiteralPath $notice)) { throw 'Скопируйте ThirdPartyNotices из архива EOS рядом с каталогом SDK.' }
        Copy-Item -LiteralPath $notice -Destination 'dist/EOS-ThirdPartyNotices.txt'
        $nsisOptions += '/DWITH_EOS'
    }
    & $MakeNsis @nsisOptions Packaging/Setup.nsi
    if ($LASTEXITCODE -ne 0) { throw 'Ошибка сборки NSIS' }
    Get-FileHash dist/AsterwyldSetup.exe,dist/Asterwyld.exe
}
finally { Pop-Location }
