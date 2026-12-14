#!/usr/bin/env bash
set -e
if ! command -v cargo >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain stable
  export PATH="$HOME/.cargo/bin:$PATH"
fi
if ! command -v wasm-pack >/dev/null 2>&1; then
  cargo install wasm-pack
  export PATH="$HOME/.cargo/bin:$PATH"
fi
cd ../rust-core
rustup target add wasm32-unknown-unknown 2>/dev/null || true
wasm-pack build --target web --release
mkdir -p ../web/public/wasm
cp pkg/* ../web/public/wasm/
cd ../web
npm run build:next
