# Commits the named files, and only them, onto the current branch, for a checkout where
# other work is in progress at the same time. Everything else in the checkout, staged or
# not, is left as it is. The commit is built in a private index from the HEAD read at the
# start and moved onto the branch only if HEAD still points there, so a commit made by
# another process in between is never undone: the script then stops and can be run again.
# It does not push.
#
#   tools\commit-own.ps1 -Message "Subject" -Paths app\src\a.js, crates\x\src\b.rs
#   tools\commit-own.ps1 -Message "Subject" -Patches own.patch
#
# -Paths    files or folders taken whole from the working tree; a deleted file is removed
# -Patches  patch files applied to the commit, for a file where only some changes are yours
#           (git diff -- <file> > own.patch, then delete the hunks that are not yours)
[CmdletBinding(PositionalBinding = $false)]
param(
    [Parameter(Mandatory = $true)] [string] $Message,
    [string[]] $Paths = @(),
    [string[]] $Patches = @()
)

$ErrorActionPreference = 'Stop'

# Run with `powershell -File`, a list such as `a, b` arrives as the strings "a," and "b".
$split = { param($list) @($list | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }
$Paths = @(& $split $Paths)
$Patches = @(& $split $Patches)

if (-not $Paths.Count -and -not $Patches.Count) { throw 'Name the files to commit with -Paths or -Patches.' }

$top = & git rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0) { throw 'Not inside a git checkout.' }
function Invoke-Git {
    $output = & git -C $top @args
    if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed" }
    $output
}
# Paths are read against the current folder, which may be below the checkout's root.
$here = (Get-Location).Path
$Paths = @($Paths | ForEach-Object { [IO.Path]::GetFullPath((Join-Path $here $_)) })

# A patch written with `>` in Windows PowerShell is UTF-16 or carries a byte order mark and
# CRLF line ends, which git apply rejects. Each is rewritten as UTF-8 with LF ends.
$cleanPatches = @($Patches | ForEach-Object {
    $text = [IO.File]::ReadAllText([IO.Path]::GetFullPath((Join-Path $here $_))) -replace "`r`n", "`n"
    $clean = Join-Path ([IO.Path]::GetTempPath()) ("commit-own-" + [guid]::NewGuid() + ".patch")
    [IO.File]::WriteAllText($clean, $text, (New-Object Text.UTF8Encoding $false))
    $clean
})
$base = Invoke-Git rev-parse HEAD
$index = Join-Path ([IO.Path]::GetTempPath()) ("commit-own-" + [guid]::NewGuid() + ".index")
try {
    $env:GIT_INDEX_FILE = $index
    Invoke-Git read-tree $base | Out-Null
    if ($Paths.Count) { Invoke-Git add -A -- @Paths | Out-Null }
    foreach ($patch in $cleanPatches) { Invoke-Git apply --cached $patch | Out-Null }
    $tree = Invoke-Git write-tree
    if ($tree -eq (Invoke-Git rev-parse "$base^{tree}")) { throw 'Nothing to commit: the named files are as HEAD has them.' }
    $commit = Invoke-Git commit-tree $tree -p $base -m $Message
} finally {
    Remove-Item Env:GIT_INDEX_FILE -ErrorAction SilentlyContinue
    Remove-Item $index -ErrorAction SilentlyContinue
    $cleanPatches | ForEach-Object { Remove-Item $_ -ErrorAction SilentlyContinue }
}

& git -C $top update-ref -m "commit-own: $Message" HEAD $commit $base
if ($LASTEXITCODE -ne 0) { throw "HEAD moved since $base was read; nothing was committed. Run the script again." }

# The checkout's own index still holds the committed files as the old HEAD had them.
$changed = @(Invoke-Git diff --name-only --no-renames $base $commit)
if ($changed.Count) { Invoke-Git reset -q $commit '--' @changed | Out-Null }
Invoke-Git log -1 --format='%h %s' $commit
