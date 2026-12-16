# ChatVCR

ChatVCR is a local desktop workspace for studying video references and drafting production material. It uses Tauri v2, React, TypeScript, Rust and SQLite. The normal profile opens an empty workspace and saves chats and Library drafts locally. YouTube import and assistant replies show setup messages when a provider is unavailable. Assistant replies can use a local system voice for read-aloud. Voice generation, account services, sharing and external integrations are preview controls.

## Run on macOS

Use an up-to-date macOS WebKit, Xcode Command Line Tools, stable Rust via rustup, Node 24 and Bun 1.4.5. Install the Command Line Tools with `xcode-select --install` if needed. From a clean checkout on an Intel or Apple Silicon Mac, run these commands.

```sh
npm install -g bun@1.4.5
rustup toolchain install stable
rustup default stable
bun install --frozen-lockfile
bun run tauri dev
```

## Try the offline creator demo

Quit the app and run the following command. This opt-in debug profile uses fictional channels, two timestamped excerpts, simulated import progress and deterministic replies. It works without network access or API keys.

```sh
CHATVCR_PROFILE=demo bun run tauri dev
```

1. Open **Channels → Tide Notes → Ask in Chat**. Choose **Compare the hooks in my saved videos**, press Enter and open both 00:00 citations.
2. Switch **ChatVCR Chat** to **ChatVCR Work** in the composer. Ask for a 45-second vertical Short. Open **Storyboard**, then edit **Narrator direction** and choose **Save to Library**.
3. Quit with Command + Q and restart with the same command. In **Library → Voice**, open the saved draft to revisit the original conversation or choose **Use in Work** to reuse it.

For the supplied conversation, expand **Recents → Why the ocean glows**. **Tasks** lists its outputs and sources. The sidebar sliders open organizational preferences and section creation. Option + Up/Down moves a focused chat in manual order. Shift + Enter inserts a line break.

## Try interactive replies

In a fresh demo conversation, send `/reply` or ask “Give me two hooks for a Short about glowing waves. Show me how to film the first 10 seconds.” Open the **0:03** citation, then open the Markdown filename. Select **The wave** to change the shots, narration, JSON prompt and script together. Choose **Write the next 35 seconds** and press Send to continue. Use **Try again** to create a separate answer version.

The demo also accepts `/markdown` for formatted notes, `/table` for a table with TSV copy and CSV export, and `/media` for references with local media. In a new conversation ask “What’s a cold open?” for a short prose reply. To run the offline replay and interaction checks from the repository root, use the following commands.

```sh
bun run test -t "byte-at-a-time|actual demo adapter"
bun run test:e2e tests/replies.spec.ts --workers=1
```

### Add a block type

Extend the versioned schema and its runtime validator in `src/data/reply/contract.ts`. Add the type to the provider's available blocks in `generation.ts`, register its keyboard-accessible view in `reply/Blocks.tsx` and define both text formats in `serialize.ts`. Route new actions through `dispatchMessageAction` with an explicit capability. Cover the schema, stream, fallback, selected export, persistence and keyboard behavior in tests.

## Build for Intel macOS

Quit the development app before building. To build and launch a standalone Intel debug app on an Intel Mac, run the following.

```sh
rustup target add x86_64-apple-darwin
bun run tauri build --debug --target x86_64-apple-darwin --bundles app
open src-tauri/target/x86_64-apple-darwin/debug/bundle/macos/ChatVCR.app
```

The same build command cross-compiles on Apple Silicon. For the host architecture use `bun run tauri build --debug --bundles app`. To open the Intel bundle with the offline demo, quit the current instance and launch its executable from Terminal.

```sh
CHATVCR_PROFILE=demo src-tauri/target/x86_64-apple-darwin/debug/bundle/macos/ChatVCR.app/Contents/MacOS/chatvcr
```

## Local profiles

The app stores `local.sqlite3` and `demo.sqlite3` under `~/Library/Application Support/com.codewithabdul.chatvcr/`. Release builds always use the local profile. Temporary chats, unsent composer text, unsaved edits, tabs and navigation last only for the session. Save a draft to Library to keep a revision and its origin across restarts.

The first launch on a version 1 database upgrades it in a single transaction. Version 2 adds channel and asset tables and preserves existing message IDs, projects, chats, sections, edits and compatible preferences. It maps **By connection** to **By channel**. Only the demo profile receives the new sample records, so an upgraded demo can also contain earlier examples.

Version 3 adds a reply state table for each answer's revisions, choices and feedback. Original messages retain their IDs and render through the existing history view.

For a fresh demo, quit all ChatVCR processes and move the existing demo database to a backup folder. The next launch with `CHATVCR_PROFILE=demo` seeds a fresh demo.

```sh
dir="$HOME/Library/Application Support/com.codewithabdul.chatvcr"
backup=$(mktemp -d "$dir/demo-backup.XXXXXX") && mv "$dir/demo.sqlite3" "$backup/"
```

## Checks

The UI suite uses Google Chrome, starts Vite on port 1420 and writes captures to `test-results/`. The Vite development preview uses the demo fixtures in isolated browser storage. Native builds use Tauri commands for all database operations.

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
