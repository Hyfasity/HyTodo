#!/usr/bin/env bash
# Builds the command line the app carries (docs/desktop.md#命令行) for the platform Tauri builds for,
# into src-tauri/binaries where tauri.macos.conf.json and tauri.windows.conf.json take it from. Tauri
# runs it before building; on its own it builds for this computer.
set -euo pipefail

triple=${TAURI_ENV_TARGET_TRIPLE:-$(rustc --print host-tuple)}
host=$(rustc --print host-tuple)
cd "$(dirname "$0")/../.."
if [[ $triple == *-windows-* && $host != *-windows-* ]]; then
  # Building Windows on a Mac: cargo-xwin brings MSVC's linker and SDK.
  cargo xwin build --release --locked -p nexttodo-cli --target "$triple"
else
  # On the platform's own machine, which is what Windows and macOS builds do here.
  cargo build --release --locked -p nexttodo-cli --target "$triple"
fi
if [[ $triple == *-windows-* ]]; then ext=.exe; else ext=; fi
mkdir -p apps/desktop/src-tauri/binaries
# Where the build went: the environment, or the project's .cargo/config.toml, which keeps it off the
# cloud-synced tree.
target_dir=${CARGO_TARGET_DIR:-$(sed -n 's|^target-dir *= *"\(.*\)"|\1|p' .cargo/config.toml)}
cp "${target_dir:-target}/$triple/release/nexttodo$ext" "apps/desktop/src-tauri/binaries/nexttodo-$triple$ext"
