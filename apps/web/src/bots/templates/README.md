# BotDeck template v1

Create a copy sends the bot the make-template skill and a unique private draft path in `.bot/`. The draft stays outside the shareable folder so untrusted files never have to be removed from an export. When the reply finishes, the chat client filters the draft and writes `.botdeck-template/` through the bot’s environment. It writes the manifest last and clears the draft. Reopening the chat reads the result by request ID.

- `template.json` holds `schema: 1`, the UUID `id`, `name`, `description`, `avatar` (BotDeck shape and color), `author` (GitHub handle or empty), numeric `version` starting at 1 and ISO timestamp `created`.
- `includes` contains `instructions` (boolean), `skills` and `routines` (name arrays), `memories` (count) and `apps` (connector names to reconnect). Optional `published` holds `gistId`, `url`, `audience` (`link` or `gallery`) and the `version` last shared. Only the publisher sets it.
- `AGENTS.md` contains general instructions and a first-chat introduction that asks for the new owner’s name and necessary details.
- `skillFiles` lists the included relative paths under `.agents/skills/<name>/`. Only Markdown and plain text documents are accepted. Built-in skills come from the installer.
- `routines.json` contains an array of objects with string fields `name`, `schedule` and `prompt`. No tasks are activated on export.
- `memory/general.md` holds one bullet per general memory.
- `leftOut` records categories of additional removals (`files`, `redacted`). It never stores the matched text.

## Privacy boundary

The skill selects reusable content. The client independently reconstructs the files from allowed fields, checks paths, rejects binary, personal, code-like and oversized content (256 KiB per file), and scrubs common secrets, email addresses, handles and owner names. Chats, account folders, run history, personal memory files, environment files, keys, tokens, credentials and scripts are excluded. Free text can still contain identifying context. Review the included documents before sharing.

Publishers must revalidate the manifest and documents and export only the fixed documents and listed skill files. Never archive the workspace or even the template folder recursively. Workspace files can change outside BotDeck, and the write-only replacement process can leave empty retired documents.

## Sharing

Publish, Update and Delete run the user's own GitHub CLI (`gh`) on the bot's machine through the `bots.shareTemplate` RPC. The app never reads, stores or asks for a token; a missing or signed-out `gh` shows the sign-in step. Each step re-reads the fixed documents and listed skill files and runs the filter again before anything is sent.

- The template is one gist. Gists are flat, so a path's folders are joined with `~` (`.agents~skills~research~SKILL.md`). Its `template.json` carries the author's GitHub handle and the version, never `published`.
- Anyone with the link is a secret gist. Public gallery is a public gist plus a pull request from the user's account adding `{gistId, name, description, author, category}` to `templates/index.json` (a JSON array) in `LaytonGott/botdeck` on `bot-mode`, from branch `template-<gistId>`.
- The link is `https://laytongott.github.io/botdeck/t/#<gistId>`. Update replaces the same gist's files and raises `version`; bots people already added keep their own copy. Delete removes the gist and closes the gallery pull request if it is still open.
