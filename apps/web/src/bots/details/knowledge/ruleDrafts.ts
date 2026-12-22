import { create } from "zustand";

/**
 * What is typed in each bot's "+ Add rule" field, by project key. It lives outside the Rules
 * card so the draft is still there after the full rules editor and Back.
 */
export const useRuleDrafts = create<{
  readonly drafts: Readonly<Record<string, string>>;
  readonly pending: ReadonlySet<string>;
}>(() => ({
  drafts: {},
  pending: new Set(),
}));

export async function submitRuleDraft(
  key: string,
  draft: string,
  add: (draft: string) => Promise<boolean>,
) {
  const { pending } = useRuleDrafts.getState();
  if (pending.has(key)) return false;
  useRuleDrafts.setState({ pending: new Set(pending).add(key) });
  try {
    return (await add(draft)) && takeRuleDraft(key, draft);
  } finally {
    const remaining = new Set(useRuleDrafts.getState().pending);
    remaining.delete(key);
    useRuleDrafts.setState({ pending: remaining });
  }
}

/** Keeps `text` as the bot's draft; an empty one is dropped. */
export function setRuleDraft(key: string, text: string): void {
  useRuleDrafts.setState(({ drafts }) => {
    const { [key]: _old, ...rest } = drafts;
    return { drafts: text ? { ...rest, [key]: text } : rest };
  });
}

/** Drops the draft once its rule is added, unless it changed since: then it is the next rule. */
export function takeRuleDraft(key: string, sent: string): boolean {
  if (useRuleDrafts.getState().drafts[key] !== sent) return false;
  setRuleDraft(key, "");
  return true;
}
