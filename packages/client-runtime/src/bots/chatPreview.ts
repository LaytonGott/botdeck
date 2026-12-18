import type {
  EnvironmentId,
  OrchestrationV2ThreadTranscript,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import { scopedThreadKey } from "../environment/scoped.ts";
import type { EnvironmentThreadShell } from "../state/shell.ts";

export interface BotChatPreview {
  readonly text: string;
  readonly role: "assistant" | "user";
  readonly at: string | null;
}

export function latestMessage(transcript: OrchestrationV2ThreadTranscript): BotChatPreview | null {
  for (let i = transcript.items.length - 1; i >= 0; i--) {
    const { item } = transcript.items[i]!;
    if (item.type === "user_message" || (item.type === "assistant_message" && !item.streaming)) {
      return {
        text: item.text,
        role: item.type === "user_message" ? "user" : "assistant",
        at: DateTime.formatIso(item.completedAt ?? item.startedAt ?? item.updatedAt),
      };
    }
  }
  return null;
}

export function previewLine(text: string, max = 120): string {
  const line = text
    .replace(/!?\[([^[\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
    .replace(/^[^\S\r\n]*(?:>[^\S\r\n]*)+/gm, "")
    .replace(/^[^\S\r\n]*(?:#{1,6}|[-+*]|\d+[.)])(?:[^\S\r\n]+|$)/gm, "")
    .replace(/[*`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length <= max) return line;
  if (max < 1) return "";
  const chars = Array.from(line);
  return chars.length <= max
    ? line
    : chars
        .slice(0, max - 1)
        .join("")
        .trimEnd() + "…";
}

export function hasUserMention(text: string): boolean {
  return /^[^\S\r\n]*@user(?=$|[\s\p{P}])/imu.test(text);
}

export function userMentionBody(text: string): string | null {
  const line = text.split(/[\r\n\u2028\u2029]/).find(hasUserMention);
  return (
    line
      ?.trimStart()
      .slice("@user".length)
      .replace(/^[\p{P}\p{S}\s]+/u, "")
      .trim() ?? null
  );
}

export interface PreviewTarget {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  /** Changes when the chat has new settled content. */
  readonly revision: string;
  readonly working: boolean;
}

export function previewTargetsForBots(
  bots: ReadonlyArray<{
    readonly chatRef: ScopedThreadRef | null;
    readonly chat: Pick<EnvironmentThreadShell, "latestRun"> | null;
    readonly lastActivityAt: string | null;
    readonly working: boolean;
  }>,
): PreviewTarget[] {
  return bots.flatMap(({ chatRef, chat, lastActivityAt, working }) =>
    chatRef && chat
      ? [
          {
            ...chatRef,
            key: scopedThreadKey(chatRef),
            revision: `${lastActivityAt}:${chat.latestRun?.completedAt ?? ""}`,
            working,
          },
        ]
      : [],
  );
}

export interface BotPreviewStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ReadonlyMap<string, BotChatPreview | null>;
  want(targets: ReadonlyArray<PreviewTarget>): void;
  /** Undefined until loaded, null for a transcript without a settled message. */
  peek(key: string): BotChatPreview | null | undefined;
}

interface WantedPreview {
  target: PreviewTarget;
  attempted: boolean;
}

export function createBotPreviewStore(
  fetchTranscript: (target: PreviewTarget) => Promise<OrchestrationV2ThreadTranscript | null>,
): BotPreviewStore {
  const wanted = new Map<string, WantedPreview>();
  const inFlight = new Set<string>();
  const listeners = new Set<() => void>();
  let snapshot = new Map<string, BotChatPreview | null>();

  function publish(next: typeof snapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  async function load(entry: WantedPreview) {
    const { target } = entry;
    const { key } = target;
    let transcript;
    try {
      transcript = await fetchTranscript(target);
    } catch {
      // Keep the last preview. A new revision gets its own attempt.
    }
    inFlight.delete(key);
    if (transcript && wanted.get(key) === entry) {
      const preview = latestMessage(transcript);
      const previous = snapshot.get(key);
      if (
        previous === undefined ||
        previous?.text !== preview?.text ||
        previous?.role !== preview?.role ||
        previous?.at !== preview?.at
      ) {
        publish(new Map(snapshot).set(key, preview));
      }
    }
    drain();
  }

  function drain() {
    for (const [key, entry] of wanted) {
      if (inFlight.size >= 3) break;
      if (entry.attempted || entry.target.working || inFlight.has(key)) continue;
      entry.attempted = true;
      inFlight.add(key);
      void load(entry);
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    peek: (key) => snapshot.get(key),
    want(targets) {
      const keys = new Set<string>();
      for (const target of targets) {
        keys.add(target.key);
        const entry = wanted.get(target.key);
        if (entry && entry.target.revision === target.revision) entry.target = target;
        else wanted.set(target.key, { target, attempted: false });
      }

      let next: typeof snapshot | undefined;
      for (const key of wanted.keys()) {
        if (keys.has(key)) continue;
        wanted.delete(key);
        if (snapshot.has(key)) {
          next ??= new Map(snapshot);
          next.delete(key);
        }
      }
      if (next) publish(next);
      drain();
    },
  };
}
