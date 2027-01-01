[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Id,
    [Parameter(Mandatory)][string]$Version,
    [Parameter(Mandatory)][string]$Map,
    [Parameter(Mandatory)][string]$Music,
    [switch]$Push
)
$ErrorActionPreference = 'Stop'
$level = (Resolve-Path -LiteralPath $Map).Path
$song = (Resolve-Path -LiteralPath $Music).Path
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    if ($Push) {
        $branch = git symbolic-ref --short HEAD
        if ($LASTEXITCODE -ne 0 -or !$branch) { throw 'Switch to a Git branch before publishing.' }
        $changes = git status --porcelain -- Maps
        if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Commit pending Maps changes before using -Push.' }
        $tip = git rev-parse HEAD
        $remote = git ls-remote origin "refs/heads/$branch"
        if ($LASTEXITCODE -ne 0 -or !$remote -or $remote.Split()[0] -ne $tip) {
            throw 'Sync the current branch with origin before using -Push.'
        }
    }
    dotnet run --project Tools/MapPublisher -c Release -- "$Id" "$Version" "$level" "$song"
    if ($LASTEXITCODE -ne 0) { throw 'Map preparation failed.' }
    if (!$Push) { Write-Output 'Prepared locally. Review Maps and publish with Git.'; return }
    $files = @("Maps/$Id/$Version/level.asterwyld","Maps/$Id/$Version/music.wav","Maps/$Id/versions.json")
    if (git diff --name-only -- Maps/catalog.json) { $files += 'Maps/catalog.json' }
    git add -- @files
    if ($LASTEXITCODE -ne 0) { throw 'git add failed.' }
    git commit --only -m "Publish $Id $Version with soundtrack" -- @files
    if ($LASTEXITCODE -ne 0) { throw 'git commit failed.' }
    git push origin "HEAD:refs/heads/$branch"
    if ($LASTEXITCODE -ne 0) { throw 'Push failed. The local commit is saved. Check permissions and branch protection.' }
}
finally { Pop-Location }
