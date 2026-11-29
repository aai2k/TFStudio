# Builds the Windows x64 installer and portable application.
[CmdletBinding()]
param([switch]$NonInteractive)
$ErrorActionPreference = 'Stop'

function Add-ToolPath([string]$Location) {
    $item = Get-Item -LiteralPath $Location.Trim('"')
    $folder = if ($item.PSIsContainer) { $item.FullName } else { $item.DirectoryName }
    $env:Path = "$folder;$env:Path"
}
function Find-VsDevCmd {
    if ($env:VSINSTALLDIR) {
        $dev = Join-Path $env:VSINSTALLDIR 'Common7\Tools\VsDevCmd.bat'
        if (Test-Path -LiteralPath $dev) { return $dev }
    }
    $dev = Get-Command VsDevCmd.bat -ErrorAction SilentlyContinue
    if ($dev) { return $dev.Source }
    $locator = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (Test-Path -LiteralPath $locator) {
        & $locator -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -find 'Common7\Tools\VsDevCmd.bat' | Select-Object -First 1
    }
}
function Ensure-Tool($Label, $Probe, $Package, [string[]]$Extra = @()) {
    while (!(& $Probe)) {
        if ($NonInteractive -or [Console]::IsInputRedirected) { throw "$Label is missing. Add its tools to PATH or run interactively." }
        $choice = Read-Host "$Label is missing. [D] Download with WinGet, [P] give its path, [Q] quit"
        switch ($choice) {
            'P' { Add-ToolPath (Read-Host "Path to the executable or its containing folder") }
            'D' {
                if (!(Get-Command winget.exe -ErrorAction SilentlyContinue)) { Write-Host 'Install Windows App Installer to use WinGet, or choose P.'; continue }
                & winget.exe install --id $Package --exact --accept-source-agreements --accept-package-agreements @Extra
                if ($LASTEXITCODE -ne 0) { throw "$Package installation exited $LASTEXITCODE" }
                $env:Path = "$env:Path;$([Environment]::GetEnvironmentVariable('Path','Machine'));$([Environment]::GetEnvironmentVariable('Path','User'))"
            }
            'Q' { throw 'Build cancelled.' }
        }
    }
}

Ensure-Tool 'Git' { Get-Command git.exe -ErrorAction SilentlyContinue } 'Git.Git'
Ensure-Tool 'Node.js with npm (CI uses 24.18.0)' {
    if ((Get-Command node.exe -ErrorAction SilentlyContinue) -and (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
        & node.exe (Join-Path $PSScriptRoot 'tools/check-build-node.cjs')
        return $LASTEXITCODE -eq 0
    }
} 'OpenJS.NodeJS.LTS'
Ensure-Tool 'Rust with Cargo (x64 MSVC)' {
    if ((Get-Command rustc.exe -ErrorAction SilentlyContinue) -and (Get-Command cargo.exe -ErrorAction SilentlyContinue)) {
        return [bool](& rustc.exe -vV | Select-String '^host: x86_64-pc-windows-msvc$')
    }
} 'Rustlang.Rustup'
Ensure-Tool 'Visual Studio C++ Build Tools with the Windows SDK (VsDevCmd.bat)' { Find-VsDevCmd } 'Microsoft.VisualStudio.2022.BuildTools' @('--override','--passive --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended')
Push-Location -LiteralPath (Split-Path -Parent (Find-VsDevCmd))
try {
    $vars = & cmd.exe /d /c 'call .\VsDevCmd.bat -arch=x64 -host_arch=x64 >nul && set'
    if ($LASTEXITCODE -ne 0) { throw 'Visual Studio developer environment failed to initialize.' }
    foreach ($line in $vars) {
        if ($line -match '^([^=]+)=(.*)$') { [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process') }
    }
} finally { Pop-Location }
& npm.cmd --prefix (Join-Path $PSScriptRoot 'app') run release:build
exit $LASTEXITCODE
