# Bot templates gallery

`index.json` lists the bot templates shown under **Bot templates** in BotDeck. The app reads it from
`https://raw.githubusercontent.com/LaytonGott/botdeck/bot-mode/templates/index.json`.

## Submit a template

1. In BotDeck, open your bot, choose **Share** → **Create a copy**, and check what the copy includes.
2. Choose **Publish** → **Public gallery**.
3. BotDeck publishes the template as a public gist from your GitHub account and opens a pull request
   that adds one entry to `index.json`. Once it is merged, the template shows in the gallery.

You can also open the pull request by hand. Each entry is:

```json
{
  "gistId": "the gist's id",
  "name": "X Writer",
  "description": "Drafts posts in your voice. You approve every one.",
  "author": "your-github-handle",
  "category": "general"
}
```

The gist holds the files BotDeck exported: `template.json`, `AGENTS.md`, `memory~general.md`,
`routines.json` and skill documents (folders joined with `~`). Every computer that adds the bot runs
the template filter on them again.

## Review checklist

- The gist exists, is public, and its owner is the `author`.
- Nothing personal: no names, accounts, emails, keys or chat history.
- No scripts or code. Templates hold instructions, skills as documents, routines and general
  memories only.

Update template replaces the gist's files; bots people already added keep their own copy. Delete
template removes the gist, so its link and gallery card stop working: remove the entry here too.
