# BotDeck

BotDeck is a free, open source desktop app for working with coding agents. Give each bot a project folder and instructions, chat with it, and schedule repeat work. Switch to Code mode to work directly with projects and threads.

BotDeck is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code), not affiliated with T3 Tools, Inc.

## Download and first launch

Choose an installer from [BotDeck Releases](https://github.com/LaytonGott/botdeck/releases/latest). These builds are unsigned. Only proceed if you trust the download and it came from LaytonGott/botdeck.

- **Windows x64** Run the [Setup EXE](https://github.com/LaytonGott/botdeck/releases/latest). If SmartScreen appears, select **More info > Run anyway**.
- **Mac** Download the [DMG](https://github.com/LaytonGott/botdeck/releases/latest) marked `arm64` for Apple silicon or `x64` for Intel. Drag BotDeck to Applications, eject the disk image, then open the app. If macOS blocks the first launch, go to **System Settings > Privacy & Security > Open Anyway** and confirm.

## Connect your account

Install [Claude Code](https://code.claude.com/docs/en/overview) or [Codex CLI](https://github.com/openai/codex). In a terminal, run `claude` or `codex` and follow the sign-in prompts with your own account. Restart BotDeck, pick that provider, and choose a folder for your first bot. Your provider's usage limits and charges still apply.

## Updates

Release builds check [GitHub Releases](https://github.com/LaytonGott/botdeck/releases) for updates. Choose **Download update**, then **Restart** when the update is ready. On Windows the installer runs automatically. On Mac, BotDeck checks the ZIP against the release's SHA-512 checksum and replaces the app where you installed it. If the folder is read-only, Download opens the release page so you can install the new DMG yourself.

## Build from source

Install [Vite+](https://viteplus.dev/), the Node version in [package.json](package.json), and the [native build tools for your platform](docs/operations/00_development.md#macos-dmg-prerequisites). From the repository root, run `vp install`, then choose one command.

```sh
# Windows x64
node scripts/build-desktop-artifact.ts --platform win --target nsis --arch x64

# Apple silicon (use --arch x64 for Intel)
node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch arm64
```

Local builds have no update feed by default.

## License

The source is available under the [MIT License](LICENSE). T3 Tools retains its [trademarks and branding](TRADEMARK.md). See the [original T3 Code README](docs/T3-README.md).
