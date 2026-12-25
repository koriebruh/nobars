#!/bin/sh
set -eu
if [ -x .tools/cargo/bin/cargo ]; then
  export RUSTUP_HOME="$PWD/.tools/rustup" CARGO_HOME="$PWD/.tools/cargo"
  export PATH="$CARGO_HOME/bin:$PATH"
fi
(
  cd sync
  cargo fmt --check
  cargo clippy --all-targets -- -D warnings
  cargo test
  cargo build --release --target wasm32-unknown-unknown
)
cp sync/target/wasm32-unknown-unknown/release/nobar_sync.wasm public/sync.wasm
