param([string]$MakeNsis = "makensis.exe", [switch]$WithEOS)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if ($WithEOS -and !(Test-Path -LiteralPath 'Online/eos.local.json')) {
        throw 'Для сборки EOS нужен локальный файл конфигурации.'
    }
    $mode = $WithEOS.IsPresent.ToString().ToLowerInvariant()
    dotnet publish Client -c Release -r win-x64 --self-contained true "-p:EnableEOS=$mode" -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -o dist
    if ($LASTEXITCODE -ne 0) { throw 'Ошибка публикации клиента' }
    $fx = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319'
    $compiler=Join-Path (Split-Path (Get-Command dotnet.exe).Source) "sdk/$(dotnet --version)/Roslyn/bincore/csc.dll"
    $refs=@('mscorlib','System','System.Core','System.Windows.Forms','System.Drawing','System.Web.Extensions','System.Net.Http') | ForEach-Object { "/reference:$fx/$_.dll" }
    $digest=(Get-FileHash -LiteralPath 'dist/RuneHall.exe').Hash
    Set-Content -LiteralPath dist/Bundle.g.cs -Value ('internal static class Bundle { internal const string Digest = "'+$digest+'"; }') -Encoding ascii
    dotnet $compiler /nologo /target:winexe /platform:x64 /deterministic /nostdlib /langversion:latest /codepage:65001 /optimize+ /win32icon:Packaging/RuneHall.ico /out:dist/RuneHallLauncher.exe @refs Packaging/Launcher.cs dist/Bundle.g.cs
    if ($LASTEXITCODE -ne 0) {throw 'Ошибка сборки лаунчера'}
    Get-Item dist/RuneHallLauncher.exe | Select-Object Name,Length
    & $MakeNsis /V3 /INPUTCHARSET UTF8 Packaging/Setup.nsi
    if ($LASTEXITCODE -ne 0) { throw 'Ошибка сборки NSIS' }
    Get-FileHash dist/RuneHallSetup.exe,dist/RuneHall.exe
}
finally { Pop-Location }
