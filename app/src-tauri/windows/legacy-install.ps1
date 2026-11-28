param(
    [Parameter(Mandatory)][ValidateSet('Check', 'Finish', 'Uninstall')][string]$Action,
    [Parameter(Mandatory)][ValidateSet('CurrentUser', 'AllUsers')][string]$Scope,
    [Parameter(Mandatory)][string]$InstallDir
)
$ErrorActionPreference = 'Stop'
# This helper runs in Windows PowerShell even when setup was launched from PowerShell 7.
$env:PSModulePath = [IO.Path]::Combine($PSHOME, 'Modules')
$legacyId = 'f8b21802-5f9b-588f-acb9-fd29df71c7a1'
$uninstallKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall'
$maintenanceKey = 'Software\TFStudio\Setup'
$selectedHive = if ($Scope -eq 'CurrentUser') { 'CurrentUser' } else { 'LocalMachine' }
$otherHive = if ($Scope -eq 'AllUsers') { 'CurrentUser' } else { 'LocalMachine' }

function Read-Value($hive, $path, $name) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, 'Registry64')
    try {
        $key = $base.OpenSubKey($path)
        if ($null -ne $key) {
            try { return $key.GetValue($name) } finally { $key.Dispose() }
        }
    } finally { $base.Dispose() }
}

function Full-Path([string]$path) {
    if (!$path) { return '' }
    $full = [IO.Path]::GetFullPath($path.Trim('"'))
    if ($full.TrimEnd('\') -eq [IO.Path]::GetPathRoot($full).TrimEnd('\')) { return [IO.Path]::GetPathRoot($full) }
    return $full.TrimEnd('\')
}

function Get-Attributes($path) {
    try { return [IO.File]::GetAttributes($path) }
    catch [IO.FileNotFoundException] { return $null }
    catch [IO.DirectoryNotFoundException] { return $null }
}

function Read-Sha256($path) {
    $file = [IO.File]::OpenRead($path)
    try {
        $sha = [Security.Cryptography.SHA256]::Create()
        try { return [BitConverter]::ToString($sha.ComputeHash($file)).Replace('-', '') }
        finally { $sha.Dispose() }
    } finally { $file.Dispose() }
}

function Use-LegacyFiles {
    if (!('LegacyFiles' -as [type])) {
        [void][Reflection.Assembly]::Load([IO.File]::ReadAllBytes("$PSScriptRoot\legacy-files.dll"))
    }
}

function Has-PlainParents($path) {
    $dir = [IO.DirectoryInfo]$path
    while ($null -ne $dir) {
        $attr = Get-Attributes $dir.FullName
        if ($null -ne $attr -and ($attr.HasFlag([IO.FileAttributes]::ReparsePoint) -or
                                  !$attr.HasFlag([IO.FileAttributes]::Directory))) { return $false }
        $dir = $dir.Parent
    }
    return $true
}

function Get-LegacyFolder($hive) {
    $command = Read-Value $hive "$uninstallKey\$legacyId" 'UninstallString'
    if (!$command) { return '' }
    if ($command -notmatch '^"([^"]+\\Uninstall TFStudio\.exe)"(?: /(currentuser|allusers))?$') {
        throw "Unrecognized 2.1.0 uninstall entry: $command"
    }
    $mode = $Matches[2]
    if ($mode -and (($hive -eq 'CurrentUser') -ne ($mode -eq 'currentuser'))) {
        throw 'The 2.1.0 uninstall entry names a different Windows installation scope.'
    }
    $folder = Full-Path ([IO.Path]::GetDirectoryName($Matches[1]))
    $recorded = Full-Path (Read-Value $hive "Software\$legacyId" 'InstallLocation')
    if ($recorded -and $folder -ne $recorded) { throw 'The two 2.1.0 installation locations disagree.' }
    return $folder
}

function Protect-TargetFiles($target, $registered) {
    if (!(Has-PlainParents $target)) { throw "The installation path contains a link: $target" }
    Test-Closed ([IO.Path]::Combine($target, 'tf-app.exe'))
    foreach ($entry in @(@('tf-app.exe', 'MainSHA256'), @('uninstall.exe', 'UninstallerSHA256'))) {
        $path = [IO.Path]::Combine($target, $entry[0])
        $attr = Get-Attributes $path
        if ($null -eq $attr) { continue }
        if ($target -ne $registered -or $attr.HasFlag([IO.FileAttributes]::Directory) -or
            $attr.HasFlag([IO.FileAttributes]::ReparsePoint)) { throw "File already exists: $path" }
        Use-LegacyFiles
        if (![LegacyFiles]::HasOneLink($path)) { throw "The installed file has another hard link: $path" }
        $expected = Read-Value $selectedHive "$uninstallKey\TFStudio" $entry[1]
        if (!$expected) {
            if ([Diagnostics.FileVersionInfo]::GetVersionInfo($path).ProductName -ne 'TFStudio') {
                throw "Unrecognized installed file: $path"
            }
            $expected = Read-Sha256 $path
        }
        $size = ([IO.FileInfo]$path).Length
        if (![LegacyFiles]::Matches($path, $size, @($expected), $false)) { throw "The installed file changed: $path" }
        [pscustomobject]@{ Path = $path; Size = $size; Hash = $expected }
    }
}

function Get-KnownFiles {
    # File paths, lengths and SHA-256 from both published Windows 2.1.0 setup archives,
    # including their NSIS uninstallers. Shared files have one entry.
    $known = @{}
    foreach ($line in [IO.File]::ReadAllLines("$PSScriptRoot\electron-2.1.0.sha256")) {
        if ($line -notmatch '^([0-9a-f]{64}) ([0-9]+) (.+)$') { throw 'Invalid package manifest.' }
        $name = $Matches[3]
        if (!$known.ContainsKey($name)) { $known[$name] = @{} }
        $length = [long]$Matches[2]
        $known[$name][$length] = @($known[$name][$length] | Where-Object { $_ }) + $Matches[1]
    }
    return $known
}

function Match-LegacyFile($folder, $name, $known, [bool]$remove) {
    $path = [IO.Path]::GetFullPath([IO.Path]::Combine($folder, $name))
    if (!$path.StartsWith($folder.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw $path }
    if (!(Has-PlainParents ([IO.Path]::GetDirectoryName($path)))) { return $false }
    $attr = Get-Attributes $path
    if ($null -eq $attr -or $attr.HasFlag([IO.FileAttributes]::Directory) -or
        $attr.HasFlag([IO.FileAttributes]::ReparsePoint)) { return $false }
    $length = ([IO.FileInfo]$path).Length
    if (!$known[$name].ContainsKey($length)) { return $false }
    return [LegacyFiles]::Matches($path, $length, $known[$name][$length], $remove)
}

function Save-PackageHashes($target) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($selectedHive, 'Registry64')
    try {
        $key = $base.OpenSubKey("$uninstallKey\TFStudio", $true)
        if ($null -eq $key) { throw 'The installed app has no registration.' }
        try {
            if ((Full-Path $key.GetValue('InstallLocation')) -ne $target -or
                $key.GetValue('MainBinaryName') -ne 'tf-app.exe') { throw 'The new application registration changed.' }
            $key.SetValue('MainSHA256', (Read-Sha256 "$target\tf-app.exe"))
            $key.SetValue('UninstallerSHA256', (Read-Sha256 "$target\uninstall.exe"))
        } finally { $key.Dispose() }
    } finally { $base.Dispose() }
}

function Start-Retirement($folder, $target) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($selectedHive, 'Registry64')
    try {
        $key = $base.CreateSubKey($maintenanceKey)
        try {
            $key.SetValue('PendingElectronUpgrade', [string[]]@($folder, $target), 'MultiString')
            $key.Flush()
        } finally { $key.Dispose() }
    } finally { $base.Dispose() }
}

function Test-Closed($path) {
    $name = [IO.Path]::GetFileNameWithoutExtension($path)
    foreach ($process in @(Get-Process -Name $name -ErrorAction SilentlyContinue)) {
        if (!$process.Path -or (Full-Path $process.Path) -eq $path) {
            throw "Save open designs and close $path before continuing."
        }
    }
}

function Write-FailureDiagnostic($failure, $stage) {
    # Messages may contain names from the user's installation. Record only installer-owned fields.
    $cause = $failure.Exception.GetBaseException()
    $lines = @('TFStudio Windows setup helper', "action=$Action", "scope=$Scope", "phase=$stage",
               "sourceLine=$($failure.InvocationInfo.ScriptLineNumber)", "exception=$($cause.GetType().Name)",
               "hresult=$($cause.HResult)", "helperBits=$([IntPtr]::Size * 8)")
    if ($cause -is [ComponentModel.Win32Exception]) { $lines += "win32=$($cause.NativeErrorCode)" }
    $name = "TFStudio-setup-$([Guid]::NewGuid().ToString('N')).log"
    $file = [IO.File]::Open([IO.Path]::Combine([IO.Path]::GetTempPath(), $name), 'CreateNew', 'Write', 'Read')
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes(($lines -join [Environment]::NewLine) + [Environment]::NewLine)
        $file.Write($bytes, 0, $bytes.Length)
    } finally { $file.Dispose() }
}

try {
    $stage = 'validate-directory'
    $target = Full-Path $InstallDir
    $registered = Full-Path (Read-Value $selectedHive "$uninstallKey\TFStudio" 'InstallLocation')
    if ($Action -eq 'Uninstall') {
        $stage = 'verify-uninstall'
        if ($registered -ne $target) { throw 'This folder does not match the registered installation.' }
        $owned = @(Protect-TargetFiles $target $registered)
        foreach ($file in $owned) {
            if (![LegacyFiles]::Matches($file.Path, $file.Size, @($file.Hash), $true)) {
                throw "Could not remove the verified installed file: $($file.Path)"
            }
        }
        exit 0
    }
    $stage = 'read-other-installation'
    $otherNative = Full-Path (Read-Value $otherHive "$uninstallKey\TFStudio" 'InstallLocation')
    $otherLegacy = Get-LegacyFolder $otherHive
    if ($target -eq $otherNative -or $target -eq $otherLegacy) {
        throw 'This folder belongs to the other Windows installation scope.'
    }
    $stage = 'verify-target'
    if ($Action -eq 'Check') { [void](Protect-TargetFiles $target $registered) }
    $stage = 'validate-upgrade-location'
    $folder = Get-LegacyFolder $selectedHive
    $stored = Read-Value $selectedHive $maintenanceKey 'PendingElectronUpgrade'
    $pending = @($stored)
    $resuming = $null -ne $stored
    if ($resuming) {
        if ($pending.Count -ne 2 -or ![IO.Path]::IsPathRooted($pending[0]) -or
            ![IO.Path]::IsPathRooted($pending[1]) -or $target -ne (Full-Path $pending[1]) -or
            ($folder -and $folder -ne (Full-Path $pending[0])) -or (!$folder -and $target -ne $registered)) {
            throw 'An unfinished upgrade belongs to another installation. Rerun setup in the original location.'
        }
        if (!$folder) { $folder = Full-Path $pending[0] }
    }
    if ($folder -and ($folder -eq $otherNative -or $folder -eq $otherLegacy)) {
        throw 'The registered 2.1.0 folder is shared by both Windows installation scopes.'
    }
    if ($Action -eq 'Check') {
        [IO.File]::WriteAllLines("$PSScriptRoot\legacy-folder.ini", @('[Legacy]', "Directory=$folder"), [Text.Encoding]::Unicode)
    }
    if ($Action -eq 'Finish') {
        $stage = 'record-installed-hashes'
        Save-PackageHashes $target
    }
    if (!$folder) { exit 0 }
    $version = Read-Value $selectedHive "$uninstallKey\$legacyId" 'DisplayVersion'
    if ($version -ne '2.1.0' -and !($resuming -and !$version)) {
        throw 'Update the older installation to 2.1.0 first.'
    }
    $stage = 'verify-electron-files'
    Test-Closed ([IO.Path]::Combine($folder, 'TFStudio.exe'))
    Use-LegacyFiles
    $known = Get-KnownFiles
    $required = @('Uninstall TFStudio.exe', 'TFStudio.exe')
    if (!$resuming) {
        foreach ($name in $required) {
            if (!(Match-LegacyFile $folder $name $known $false)) { throw "Unrecognized or busy file: $folder\$name" }
        }
    }
    if ($Action -eq 'Finish') {
        $stage = 'retire-electron-files'
        if (!$resuming) { Start-Retirement $folder $target }
        $uninstaller = 'Uninstall TFStudio.exe'
        $removed = Match-LegacyFile $folder $uninstaller $known $true
        if (!$removed -and !$resuming) { throw "Could not retire $folder\$uninstaller" }
        foreach ($name in $known.Keys) {
            if ($name -eq $uninstaller) { continue }
            try { [void](Match-LegacyFile $folder $name $known $true) }
            catch { Write-Output "Kept $name" }
        }
    }
    exit 0
} catch {
    $failure = $_
    try { Write-FailureDiagnostic $failure $stage } catch { }
    Write-Output $failure.Exception.Message
    exit 1
}
