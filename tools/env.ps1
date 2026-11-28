# Puts a Rust toolchain installed on X:\rust on the PATH of the current PowerShell session.
# rustup and cargo live there on one machine and are not on its system PATH. Where X:\rust
# does not exist, rustup is in its default folders and this script changes nothing.
if (Test-Path 'X:\rust\cargo\bin') {
    $env:RUSTUP_HOME = 'X:\rust\rustup'
    $env:CARGO_HOME = 'X:\rust\cargo'
    if (-not (($env:PATH -split ';') -contains 'X:\rust\cargo\bin')) {
        $env:PATH = "X:\rust\cargo\bin;$env:PATH"
    }
}
