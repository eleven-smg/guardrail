# Dot-source this to use the repo-local Rust toolchain:
#   . .\scripts\env.ps1
$root = Split-Path -Parent $PSScriptRoot
$env:RUSTUP_HOME = Join-Path $root '.toolchain\rustup'
$env:CARGO_HOME = Join-Path $root '.toolchain\cargo'
$env:CARGO_TARGET_DIR = Join-Path $root 'target'
$cargoBin = Join-Path $env:CARGO_HOME 'bin'
if (Test-Path $cargoBin) { $env:PATH = "$cargoBin;$env:PATH" }
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
$env:RUSTFLAGS = ''
