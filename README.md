# ChatVCR

ChatVCR is a local desktop workspace built with Tauri v2, React, TypeScript and Rust. SQLite stores the workspace and conversations on this Mac. The example reply runs locally without an API key. The model selector, external apps, account services, voice, sharing and sample documents are preview controls.

## Run on macOS

Use an up-to-date macOS WebKit, Xcode Command Line Tools, stable Rust via rustup, Node 24 and Bun 1.4.5. Install the Command Line Tools with `xcode-select --install` if needed. From a clean checkout on an Intel or Apple Silicon Mac, run these commands.

```sh
npm install -g bun@1.4.5
rustup toolchain install stable
rustup default stable
bun install --frozen-lockfile
bun run tauri dev
```

The development and debug builds open a demo profile. Expand **Recents**, use its sliders to create **Video ideas**, then hover **Plan Shorts Studio App** and choose **More options → Move to section → Video ideas**. Open the chat and use **Tasks** for outputs and sources or **Open workspace** for tabs. Manual order supports Option + Up/Down on focused chat titles. Enter sends a message and Shift + Enter inserts a line break.

Quit the development app before building. To build and launch a standalone Intel debug app on an Intel Mac, run the following.

```sh
rustup target add x86_64-apple-darwin
bun run tauri build --debug --target x86_64-apple-darwin --bundles app
open src-tauri/target/x86_64-apple-darwin/debug/bundle/macos/ChatVCR.app
```

The same build command cross-compiles on Apple Silicon. For the host architecture use `bun run tauri build --debug --bundles app`. To verify on Intel hardware, move a chat and send a message, quit with Command + Q, reopen the bundle, then check the section and message history.

## Local profiles

The app stores `demo.sqlite3` and `local.sqlite3` under `~/Library/Application Support/com.codewithabdul.chatvcr/`. Each database initializes once. Use `CHATVCR_PROFILE=local bun run tauri dev` for the separate empty profile used by release builds. A temporary chat lasts until you leave it. Drafts, tabs and navigation are session state.

To reset the demo, quit all ChatVCR processes and move the demo database to a new backup folder. The next debug launch seeds a fresh demo.

```sh
dir="$HOME/Library/Application Support/com.codewithabdul.chatvcr"
backup=$(mktemp -d "$dir/demo-backup.XXXXXX") && mv "$dir/demo.sqlite3" "$backup/"
```

## Checks

The UI suite uses Google Chrome, starts Vite on port 1420 and writes captures to `test-results/`. The Vite development preview uses isolated browser storage. Native builds use Tauri commands for all database operations.

```sh
bunx biome format src tests
bun run lint
bun run typecheck
bun run test --coverage
bun run test:e2e
bun run build
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

Keyline icons retain their license in `public/icons/LICENSE.txt`.
