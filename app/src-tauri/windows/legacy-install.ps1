param(
    [Parameter(Mandatory)][ValidateSet('Check', 'Install', 'Finish', 'Uninstall')][string]$Action,
    [Parameter(Mandatory)][ValidateSet('CurrentUser', 'AllUsers')][string]$Scope,
    [Parameter(Mandatory)][string]$InstallDir,
    [ValidatePattern('^TFStudio(?:-[0-9a-f]{32})?$')][string]$Registration = 'TFStudio'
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

function Get-NativeFolders($hive) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, 'Registry64')
    try {
        $keys = $base.OpenSubKey($uninstallKey)
        if ($null -eq $keys) { return }
        try {
            foreach ($name in $keys.GetSubKeyNames()) {
                if ($name -notmatch '^TFStudio(?:-[0-9a-f]{32})?$') { continue }
                $path = Full-Path (Read-Value $hive "$uninstallKey\$name" 'InstallLocation')
                if ($path) { $path }
            }
        } finally { $keys.Dispose() }
    } finally { $base.Dispose() }
}

function Test-SeparateInstallPaths($target, $other) {
    if (!$other -or $target -eq $other) { return }
    $comparison = [StringComparison]::OrdinalIgnoreCase
    $targetPrefix = $target.TrimEnd('\') + '\'
    $otherPrefix = $other.TrimEnd('\') + '\'
    if ($targetPrefix.StartsWith($otherPrefix, $comparison) -or $otherPrefix.StartsWith($targetPrefix, $comparison)) {
        throw 'Choose an installation folder outside the other TFStudio installation.'
    }
}

function Get-OwnedFile($path, $hashes) {
    Use-LegacyFiles
    if (![LegacyFiles]::HasOneLink($path)) { throw "The installed file has another hard link: $path" }
    $size = ([IO.FileInfo]$path).Length
    if (![LegacyFiles]::Matches($path, $size, $hashes, $false)) { throw "Unrecognized or busy file: $path" }
    [pscustomobject]@{ Path = $path; Size = $size; Hashes = $hashes }
}

function Get-NativeFiles($target, $registered, $mainName, $packageHash) {
    if (!(Has-PlainParents $target)) { throw "The installation path contains a link: $target" }
    $files = @{ 'uninstall.exe' = 'UninstallerSHA256' }
    if ($mainName) {
        Test-Closed "$target\$mainName"
        $files[$mainName] = 'MainSHA256'
    }
    foreach ($name in $files.Keys) {
        $path = [IO.Path]::Combine($target, $name)
        $attr = Get-Attributes $path
        if ($null -eq $attr) { continue }
        if ($target -ne $registered -or $attr.HasFlag([IO.FileAttributes]::Directory) -or
            $attr.HasFlag([IO.FileAttributes]::ReparsePoint)) { throw "File already exists: $path" }
        $expected = Read-Value $selectedHive "$uninstallKey\$Registration" $files[$name]
        if (!$expected) {
            if ([Diagnostics.FileVersionInfo]::GetVersionInfo($path).ProductName -ne 'TFStudio') {
                throw "Unrecognized installed file: $path"
            }
            $expected = Read-Sha256 $path
        }
        $hashes = @($expected)
        if ($packageHash -and $name -eq 'TFStudio.exe') { $hashes += $packageHash }
        Get-OwnedFile $path $hashes
    }
}

function Remove-OwnedFile($file) {
    if (![LegacyFiles]::Matches($file.Path, $file.Size, $file.Hashes, $true)) {
        throw "Could not remove the verified installed file: $($file.Path)"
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

# An in-place Electron upgrade shares the destination executable with 2.1.0.
function Get-MainDestination($target, $folder, $mainName, $known, $resuming, $packageHash) {
    $path = "$target\TFStudio.exe"
    Test-Closed $path
    $attr = Get-Attributes $path
    if ($null -eq $attr) {
        if ($target -eq $folder -and !$resuming) { throw "Missing 2.1.0 executable: $path" }
        return
    }
    if ($attr.HasFlag([IO.FileAttributes]::Directory) -or $attr.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw "File already exists: $path"
    }
    $hashes = @()
    if ($target -eq $folder) {
        $size = ([IO.FileInfo]$path).Length
        if ($known['TFStudio.exe'].ContainsKey($size)) { $hashes += $known['TFStudio.exe'][$size] }
    }
    # A retry can encounter the new file before setup has updated the native registration.
    if ($mainName -eq 'tf-app.exe' -or $resuming) { $hashes += $packageHash }
    if (!$hashes.Count) { throw "File already exists: $path" }
    Get-OwnedFile $path $hashes
}

function Install-Main($target, $destination, $obsolete) {
    [void][IO.Directory]::CreateDirectory($target)
    $temp = [IO.Path]::Combine($target, [IO.Path]::GetRandomFileName())
    [IO.File]::Copy("$PSScriptRoot\package.exe", $temp, $false)
    try {
        if ($destination) { Remove-OwnedFile $destination }
        # A reader sharing delete can keep the verified file's name occupied
        # until it closes. Retry only the non-overwriting move, never removal.
        for ($attempt = 0; $true; $attempt++) {
            try {
                [IO.File]::Move($temp, "$target\TFStudio.exe")
                break
            } catch {
                $code = $_.Exception.GetBaseException().HResult
                if (!$destination -or $attempt -ge 20 -or $code -notin @(0x80070050, 0x800700B7)) { throw }
                Start-Sleep -Milliseconds 100
            }
        }
        if ($obsolete) { Remove-OwnedFile $obsolete }
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
}

function Save-PackageHashes($target) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($selectedHive, 'Registry64')
    try {
        $key = $base.OpenSubKey("$uninstallKey\$Registration", $true)
        if ($null -eq $key) { throw 'The installed app has no registration.' }
        try {
            if ((Full-Path $key.GetValue('InstallLocation')) -ne $target -or
                $key.GetValue('MainBinaryName') -ne 'TFStudio.exe') { throw 'The new application registration changed.' }
            $key.SetValue('MainSHA256', (Read-Sha256 "$target\TFStudio.exe"))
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
    $registered = Full-Path (Read-Value $selectedHive "$uninstallKey\$Registration" 'InstallLocation')
    $mainName = $null
    if ($target -eq $registered) {
        $mainName = Read-Value $selectedHive "$uninstallKey\$Registration" 'MainBinaryName'
        if ($mainName -notin @('TFStudio.exe', 'tf-app.exe')) { throw 'Unrecognized registered TFStudio executable.' }
    }
    if ($Action -eq 'Uninstall') {
        $stage = 'verify-uninstall'
        if ($registered -ne $target) { throw 'This folder does not match the registered installation.' }
        $owned = @(Get-NativeFiles $target $registered $mainName)
        foreach ($file in $owned) { Remove-OwnedFile $file }
        exit 0
    }
    $stage = 'read-other-installation'
    $otherNative = @(Get-NativeFolders $otherHive)
    $otherLegacy = Get-LegacyFolder $otherHive
    if ($otherNative -contains $target -or $target -eq $otherLegacy) {
        throw 'This folder belongs to the other Windows installation scope.'
    }
    $stage = 'validate-upgrade-location'
    $folder = Get-LegacyFolder $selectedHive
    foreach ($existing in (@(Get-NativeFolders $selectedHive) + $otherNative + @($folder, $otherLegacy))) {
        Test-SeparateInstallPaths $target $existing
    }
    $stored = Read-Value $selectedHive $maintenanceKey 'PendingElectronUpgrade'
    $pending = @($stored)
    $resuming = $null -ne $stored
    if ($resuming) {
        if ($pending.Count -ne 2 -or ![IO.Path]::IsPathRooted($pending[0]) -or
            ![IO.Path]::IsPathRooted($pending[1])) {
            throw 'The saved state of an unfinished upgrade is invalid.'
        }
        if ((Full-Path $pending[0]) -ne (Full-Path $pending[1])) {
            throw 'A previous setup started moving TFStudio to another folder. Use that version of setup to finish the move.'
        }
        if ($target -ne (Full-Path $pending[1]) -or
            ($folder -and $folder -ne (Full-Path $pending[0])) -or (!$folder -and $target -ne $registered)) {
            throw 'An unfinished upgrade belongs to another installation. Rerun setup in the original location.'
        }
        if (!$folder) { $folder = Full-Path $pending[0] }
    }
    if ($folder -and $folder -ne $target -and !$resuming) { $folder = '' }
    if ($folder -and ($otherNative -contains $folder -or $folder -eq $otherLegacy)) {
        throw 'The registered 2.1.0 folder is shared by both Windows installation scopes.'
    }
    $known = $null
    if ($folder) {
        $version = Read-Value $selectedHive "$uninstallKey\$legacyId" 'DisplayVersion'
        if ($version -ne '2.1.0' -and !($resuming -and !$version)) {
            throw 'Update the older installation to 2.1.0 first.'
        }
        $stage = 'verify-electron-files'
        Use-LegacyFiles
        $known = Get-KnownFiles
        $required = @('Uninstall TFStudio.exe')
        if (!$resuming) {
            foreach ($name in $required) {
                if (!(Match-LegacyFile $folder $name $known $false)) { throw "Unrecognized or busy file: $folder\$name" }
            }
        }
    }
    if ($Action -ne 'Finish') {
        $stage = 'verify-target'
        $packageHash = Read-Sha256 "$PSScriptRoot\package.exe"
        $owned = @(Get-NativeFiles $target $registered $mainName $packageHash)
        $destination = $owned | Where-Object { $_.Path -eq "$target\TFStudio.exe" }
        if ($mainName -ne 'TFStudio.exe') {
            $destination = Get-MainDestination $target $folder $mainName $known $resuming $packageHash
        }
        [IO.File]::WriteAllLines("$PSScriptRoot\legacy-folder.ini", @('[Legacy]', "Directory=$folder"), [Text.Encoding]::Unicode)
        if ($Action -eq 'Install') {
            $stage = 'install-executable'
            if ($target -eq $folder -and !$resuming) { Start-Retirement $folder $target }
            $obsolete = $owned | Where-Object { $_.Path -eq "$target\tf-app.exe" }
            Install-Main $target $destination $obsolete
        }
        exit 0
    }
    $stage = 'record-installed-hashes'
    Save-PackageHashes $target
    if ($folder) {
        $stage = 'retire-electron-files'
        if (!$resuming) { Start-Retirement $folder $target }
        $uninstaller = 'Uninstall TFStudio.exe'
        $removed = Match-LegacyFile $folder $uninstaller $known $true
        if (!$removed -and !$resuming) { throw "Could not retire $folder\$uninstaller" }
        foreach ($name in $known.Keys) {
            if ($name -eq $uninstaller -or ($name -eq 'TFStudio.exe' -and $folder -eq $target)) { continue }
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
