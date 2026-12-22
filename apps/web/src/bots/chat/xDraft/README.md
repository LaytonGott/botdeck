# X draft cards

These components show an X writer bot's drafts in BotDeck: the post chats queue, a chat per post,
the writer rules editor, writing memory and new-round notifications. They only read and write files
in the bot's own folder. The writer bot itself (its instructions and the scripts that write drafts)
is separate and lives in that folder, not in this repo.

## Turning it on: `xwriter.json`

The X draft features turn on for a bot whose folder has an `xwriter.json` at its root. Without the
file, or when the file is not valid, old drafts fold into an expandable **X draft** line.
Card commands and revision updates stay hidden.

```json
{
  "accounts": [
    {
      "key": "alex",
      "name": "Alex Rivera",
      "handle": "@alex_rivera",
      "finishing": true,
      "writingMemory": true
    },
    { "key": "side", "name": "Side Project", "handle": "@side_project" }
  ]
}
```

| Field           | Meaning                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `key`           | The account's folder under `accounts/` and `runs/`. Lowercase letters, digits, `-` and `_`, up to 40.                                                                                            |
| `name`          | Display name, shown as the tooltip on the account picker.                                                                                                                                        |
| `handle`        | Shown on every label: queue rows, post chats, notifications, the rules picker and "Approve for".                                                                                                 |
| `finishing`     | Optional, default `false`. Adds **Finish post** to the account's post chats and reads `runs/<key>/<run>/finished.json`.                                                                          |
| `writingMemory` | Optional, default `false`. The first account with it on owns writing memory (`accounts/<key>/writing_memory.json` and `memory_reviews.json`). With none, the menu has no Writing memory section. |

The first account is the default in the rules picker. Queue lines for an account the file does not
list are ignored, and its drafts in chat show without a post chat link.
