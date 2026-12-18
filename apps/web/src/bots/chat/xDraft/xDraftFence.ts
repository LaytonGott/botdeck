/**
 * An ```x-draft fence, printed by the X writer bot's script (`xw/xw.py`): its info string names the run,
 * the revision, the account, and its body is the draft. Only this exact language
 * becomes a draft card; every other code block renders as it always has.
 */
export interface XDraft {
  /** `<account>/<run id>`, as the script prints it and accepts it back. */
  readonly run: string;
  readonly account: string;
  readonly runId: string;
  readonly count?: number;
  readonly rev: number;
  readonly text: string;
}

const OPEN = /^(`{3,}|~{3,})x-draft(?:[ \t]+(.*))?$/;
/** An account key is also its folder under accounts/ and runs/. */
export const ACCOUNT_KEY = /^[a-z0-9_-]{1,40}$/;
// Run ids are `<date>_<time>_<slug>`: no dots or slashes, so a path built from one stays in its folder.
const RUN_ID = /^[A-Za-z0-9_-]{1,120}$/;

function infoFields(info: string): ReadonlyMap<string, string> {
  return new Map(
    info
      .split(/[ \t]+/)
      .map((pair) => pair.split("="))
      .filter((parts): parts is [string, string] => parts.length === 2 && parts[0] !== ""),
  );
}

/** The draft in a fenced code block, or null for any other block (and for a fence still streaming). */
export function parseXDraft(markdown: string): XDraft | null {
  const lines = markdown.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  const open = OPEN.exec(lines[0] ?? "");
  if (!open || lines.length < 3) return null;
  const marker = open[1]!;
  const close = lines.at(-1)!.trimEnd();
  // A closing fence is the opening character only, at least as many times (``~ does not close).
  if (close.length < marker.length || [...close].some((char) => char !== marker[0])) return null;
  const fields = infoFields(open[2] ?? "");
  const [account, runId, extra] = (fields.get("run") ?? "").split("/");
  const rev = Number(fields.get("rev") ?? "1");
  const count = Number(fields.get("count"));
  if (extra !== undefined || !account || !runId) return null;
  if (!ACCOUNT_KEY.test(account) || !RUN_ID.test(runId)) return null;
  if (!Number.isInteger(rev) || rev < 1) return null;
  return {
    run: `${account}/${runId}`,
    account,
    runId,
    ...(count === 1 || count === 2 || count === 3 ? { count } : {}),
    rev,
    text: lines.slice(1, -1).join("\n"),
  };
}

/** Where the card writes the final text; `xw.py final <run>` reads it from there. */
export function xDraftFinalInboxPath(draft: XDraft): string {
  return `inbox/finals/${draft.runId}.txt`;
}

/** Where the card writes a change request; `xw.py revise <run> --from-card` reads it from there. */
export function xDraftNoteInboxPath(draft: Pick<XDraft, "runId">): string {
  return `inbox/notes/${draft.runId}.txt`;
}

/** The text the card shows when it asks for a change, so the bot revises that text. */
export function xDraftBaseInboxPath(draft: Pick<XDraft, "runId">): string {
  return `inbox/notes/${draft.runId}.base.txt`;
}

/** One revision's text, as `xw.py` names it: draft.txt, then draft_v2.txt and up. */
export function xDraftRevisionPath(draft: Pick<XDraft, "account" | "runId">, rev: number): string {
  return `runs/${draft.account}/${draft.runId}/${rev === 1 ? "draft.txt" : `draft_v${rev}.txt`}`;
}

/** Written by `xw.py final` once the bot has saved it. */
export function xDraftSavedFinalPath(draft: Pick<XDraft, "account" | "runId">): string {
  return `runs/${draft.account}/${draft.runId}/final.txt`;
}

/** The run's record; its `rev` is the newest revision. */
export function xDraftRunMetaPath(draft: Pick<XDraft, "account" | "runId">): string {
  return `runs/${draft.account}/${draft.runId}/run.json`;
}

export function xDraftExemplarsPath(draft: Pick<XDraft, "account">): string {
  return `accounts/${draft.account}/exemplars.json`;
}

// The bot's AGENTS.md matches these messages word for word, so they are never translated.
export function xDraftSaveFinalMessage(draft: Pick<XDraft, "run">, rev: number): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- A command for the bot, matched by its AGENTS.md.
  return `Save final for run ${draft.run} (revision ${rev})`;
}

export function xDraftReviseMessage(draft: Pick<XDraft, "run">, note: string): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- A command for the bot, matched by its AGENTS.md.
  return `Revise run ${draft.run} from the card: ${note}`;
}

export type XDraftCardMessage =
  | { kind: "final"; run: string; rev: number | null }
  | { kind: "exemplar"; run: string }
  | { kind: "revise"; run: string; note: string };

const RUN_REF = "([a-z0-9_-]{1,32}/[A-Za-z0-9_-]{1,120})";
const FINAL_MESSAGE = new RegExp(`^Save final for run ${RUN_REF}(?: \\(revision (\\d+)\\))?$`);
const EXEMPLAR_MESSAGE = new RegExp(`^Save run ${RUN_REF} as an exemplar$`);
const REVISE_MESSAGE = new RegExp(`^Revise run ${RUN_REF} from the card: ([\\s\\S]+)$`);

/** A message the draft card sent for the user, so the chat can show it as a small chip. */
export function parseXDraftCardMessage(text: string): XDraftCardMessage | null {
  const trimmed = text.trim();
  const final = FINAL_MESSAGE.exec(trimmed);
  if (final) return { kind: "final", run: final[1]!, rev: final[2] ? Number(final[2]) : null };
  const exemplar = EXEMPLAR_MESSAGE.exec(trimmed);
  if (exemplar) return { kind: "exemplar", run: exemplar[1]! };
  const revise = REVISE_MESSAGE.exec(trimmed);
  if (revise) return { kind: "revise", run: revise[1]!, note: revise[2]!.trim() };
  return null;
}

export interface XDraftUpdate {
  readonly run: string;
  readonly rev: number;
}

const UPDATE_LINE = new RegExp(
  "^Updated " +
    RUN_REF +
    " to revision (\\d+)\\.(?: FACT GATE: (?:PASS|FAIL \\(\\d+ error\\(s\\), shown on the card\\))(?: COPY CHECK: (?:PASS|\\d+ phrase\\(s\\) reused))?)?$",
);

export function parseXDraftUpdate(markdown: string): XDraftUpdate | null {
  const match = UPDATE_LINE.exec(markdown.trim());
  return match ? { run: match[1]!, rev: Number(match[2]) } : null;
}

/** Hide obsolete diagnostics in archived conversations. */
export function isFactGateEcho(markdown: string): boolean {
  const lines = markdown.split(/\r?\n/).filter((line) => line.trim() !== "");
  return (
    lines.length > 0 &&
    /^FACT GATE: /.test(lines[0]!.trim()) &&
    lines.slice(1).every((line) => /^\s+(?:x |~ warning: )/.test(line))
  );
}

export interface XDraftRunMeta {
  /** The newest revision. */
  readonly rev: number | null;
  /** The newest revision printed as a full card; that card is the one that updates in place. */
  readonly fenced: number | null;
  /** The revision the saved final was made from. */
  readonly finalRev: number | null;
  /** How many rewrites have failed; a new one means the last request will not land. */
  readonly errorCount: number;
}

function positiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
}

/** What the card needs from `run.json`, with nulls for anything missing or unreadable. */
export function readRunMeta(runJson: string | null): XDraftRunMeta {
  const empty = { rev: null, fenced: null, finalRev: null, errorCount: 0 };
  if (runJson === null) return empty;
  try {
    const meta = JSON.parse(runJson) as {
      rev?: unknown;
      fenced?: unknown;
      final_rev?: unknown;
      errors?: unknown;
    };
    return {
      rev: positiveInt(meta.rev),
      fenced: positiveInt(meta.fenced),
      finalRev: positiveInt(meta.final_rev),
      errorCount: Array.isArray(meta.errors) ? meta.errors.length : 0,
    };
  } catch {
    return empty;
  }
}

export function xDraftSaveExemplarMessage(draft: XDraft): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- A command for the bot, matched by its AGENTS.md.
  return `Save run ${draft.run} as an exemplar`;
}

/** Whether `exemplars.json` already holds `final` as this run's exemplar. */
export function isSavedExemplar(
  exemplarsJson: string | null,
  draft: XDraft,
  final: string,
): boolean {
  if (exemplarsJson === null) return false;
  try {
    const posts: unknown = (JSON.parse(exemplarsJson) as { posts?: unknown }).posts;
    if (!Array.isArray(posts)) return false;
    return posts.some(
      (post: { id?: unknown; post?: unknown }) =>
        post.id === `own-${draft.runId}` &&
        typeof post.post === "string" &&
        post.post.trim() === final.trim(),
    );
  } catch {
    return false;
  }
}

/** Text as the script stores it: LF newlines, no outer blank lines. */
export function normalizeDraftText(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}
