# Bot kit

- `bot-template/`: the files every bot gets (instructions, memory, the bot-protocol skill). The app reads them through `apps/web/src/bots/botTemplate.ts`.
- `scripts/create-bot.mjs`: makes a bot from the template and registers it.

```powershell
node bots/scripts/create-bot.mjs --name "Scout" --title "Finds AI posts worth writing about" --provider codex --model <slug>
```

Run with `--dry-run` to see what it would do, or `--no-register` to only make the folder.
