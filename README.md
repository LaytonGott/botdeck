# BotDeck

BotDeck is a free, open source desktop app for working with coding agents. Give each bot a project folder and instructions, chat with it, and schedule repeat work. Switch to Code mode to work directly with projects and threads.

BotDeck is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code), not affiliated with T3 Tools, Inc.

## Download and first launch

Choose an installer from [BotDeck Releases](https://github.com/LaytonGott/botdeck/releases/latest). These builds are unsigned. Only proceed if you trust the download and it came from LaytonGott/botdeck.

- **Windows x64** Run the [Setup EXE](https://github.com/LaytonGott/botdeck/releases/latest). If SmartScreen appears, select **More info > Run anyway**.
- **Mac** Download the [DMG](https://github.com/LaytonGott/botdeck/releases/latest) marked `arm64` for Apple silicon or `x64` for Intel. Drag BotDeck to Applications, eject the disk image, then open the app. If macOS blocks the first launch, go to **System Settings > Privacy & Security > Open Anyway** and confirm.

## Connect your account

The first time you open BotDeck it shows a setup page. Click **Set up** next to Claude or ChatGPT. BotDeck installs it if it is missing, then opens the sign-in page in your browser. Use your own Claude or ChatGPT account. Your provider's usage limits and charges still apply.

To do this later, click **Connect** on the bots screen or open **Settings > Providers**.

## Updates

Release builds check [GitHub Releases](https://github.com/LaytonGott/botdeck/releases) for updates. Choose **Download update**, then **Restart** when the update is ready. Before installing, BotDeck checks the download against a signature made with the BotDeck update key, which never leaves Layton's machine. If the signature is missing or wrong, BotDeck installs nothing and says "Update couldn't be verified" with a link to the Releases page. On Windows the installer then runs automatically, and BotDeck keeps the checked installer locked until it finishes. On Mac, BotDeck replaces the app where you installed it, but only when that folder belongs to you and nobody else can change it, such as `~/Applications` (Developer ID builds hand the checked ZIP to Squirrel instead). If that folder changes while BotDeck is closing, BotDeck installs nothing and does not reopen; get the update from the Releases page instead. If this build has no update key, the Mac app sits in a shared or read-only folder such as `/Applications`, or the platform is unsupported (including Linux), **Download update** opens the Releases page. Remote requests return the Releases link without opening a browser on the host.

## Releasing

1. Push a `v` tag on `bot-mode` (for example `v1.2.0`). The BotDeck release workflow builds Windows and Mac and creates a **draft** release. Drafts are invisible to the updater.
2. Download the draft's Windows `.exe` and Mac `-mac.zip` files into a folder on your own machine (`gh release download v1.2.0 --repo LaytonGott/botdeck --pattern '*.exe' --pattern '*-mac.zip'`) and check them against the trusted build artifacts. Then sign those same local files. Keep the Ed25519 private key off GitHub and outside this repository.

   ```sh
   node scripts/sign-botdeck-release.ts v1.2.0 --key-file /path/to/botdeck-update-key.pem BotDeck-Setup-1.2.0-x64.exe BotDeck-1.2.0-arm64-mac.zip BotDeck-1.2.0-x64-mac.zip
   ```

   `--key-env NAME` reads the key from an environment variable instead. The script downloads nothing: it signs only the files you pass, so a draft changed after you checked it never gets a valid signature. It refuses, and signs nothing, if a file is missing, isn't one of the draft's update files, differs in size from the draft's copy, or if any of the draft's update files is left out. It checks each signature and uploads `<file>.sig` next to the file. It prints the public key it signed with, which must match `apps/desktop/src/updates/updateSigningKey.ts` in the build users run.

3. Confirm each installer and Mac ZIP has a matching signature, then publish with `gh release edit v1.2.0 --repo LaytonGott/botdeck --draft=false`.

Before tagging the first signed build, create a private folder outside the repository and change into it. From there, run `openssl genpkey -algorithm ed25519 -out botdeck-update-key.pem`, then `openssl pkey -in botdeck-update-key.pem -pubout` prints the public key to put in `updateSigningKey.ts`. Until that file holds a key, the app never installs updates itself.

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
