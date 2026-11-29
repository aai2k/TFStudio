# Run the Ubuntu release build in WSL, or directly under Linux PowerShell.
[CmdletBinding()]
param([string]$Distro, [string]$User, [switch]$NonInteractive)
$ErrorActionPreference = 'Stop'
$options = @()
if ($NonInteractive) { $options += '--non-interactive' }
if ($env:OS -ne 'Windows_NT') {
    & bash (Join-Path $PSScriptRoot 'build-linux.sh') @options
    exit $LASTEXITCODE
}
$wsl = Get-Command wsl.exe -ErrorAction SilentlyContinue
if (!$wsl) {
    if ($NonInteractive -or [Console]::IsInputRedirected) { throw 'Install WSL and Ubuntu, or run build-linux.sh on Ubuntu.' }
    $answer = Read-Host 'WSL is missing. [D] install Microsoft WSL with WinGet, [P] provide wsl.exe path, [Q] quit'
    switch ($answer) {
        'D' {
            & winget.exe install --id Microsoft.WSL --exact --accept-package-agreements --accept-source-agreements
            if ($LASTEXITCODE -ne 0) { throw 'WSL installation did not finish.' }
            $wsl = Get-Command wsl.exe -ErrorAction SilentlyContinue
            if (!$wsl) { throw 'Finish Windows setup and restart before building.' }
        }
        'P' { $wsl = Get-Item -LiteralPath ((Read-Host 'Path to wsl.exe').Trim('"')) }
        default { throw 'Build cancelled.' }
    }
}
$command = if ($wsl -is [IO.FileInfo]) { $wsl.FullName } else { $wsl.Source }
$distribution = if ($Distro) { $Distro } else { 'Ubuntu' }
& $command -d $distribution -- true
if ($LASTEXITCODE -ne 0) {
    if ($NonInteractive -or [Console]::IsInputRedirected) { throw "Install Ubuntu in WSL or pass -Distro with an installed distribution." }
    $answer = Read-Host "$distribution is unavailable. [D] install it with WSL, [P] pick an installed distro, [Q] quit"
    switch ($answer) {
        'D' { & $command --install -d $distribution; if ($LASTEXITCODE -ne 0) { throw 'WSL installation needs to finish before building.' } }
        'P' { & $command -l -q; $distribution = Read-Host 'Installed distribution name' }
        default { throw 'Build cancelled.' }
    }
}
$account = @()
if ($User) { $account = @('--user', $User) }
& $command -d $distribution @account --cd $PSScriptRoot -- bash -l ./build-linux.sh --wsl-copy @options
exit $LASTEXITCODE
