import { msg } from "gt-react";
import { m } from "~/i18n/messages";
import { ThreadId, type ScopedThreadRef } from "@t3tools/contracts";
import { createContext } from "react";
import type { Bot } from "../../botRoster";
import type { buildBotMessageInput } from "../botComposerSend";
import { ACCOUNT_KEY } from "./xDraftFence";
import type { XWriterConfig } from "./xWriterConfig";

/** `account` is a key from the writer's xwriter.json. */
export type Post = { account: string; batch: string; count?: number };
export type Selection = Post & { index: number };
/** Set only in a writer bot's chat: opens a post chat for one of its accounts. */
export const OpenPost = createContext<{
  open: (post: Selection) => void;
  config: XWriterConfig;
} | null>(null);
export type Scope = {
  run: string;
  bot: Bot;
  existing: boolean;
  chatRef: ScopedThreadRef;
  finish?: (rev: number, saved: boolean) => void;
  finishBusy?: boolean;
  finished?: { rev: number; saved: boolean; text: string } | null;
};
export const PostScope = createContext<Scope | null>(null);

export function postTime(batch: string) {
  const time = /^\d{4}-\d\d-\d\d_(\d\d)(\d\d)/.exec(batch);
  return time ? `${time[1]}:${time[2]}` : null;
}

export function postFor(
  config: XWriterConfig,
  account: string,
  runId: string,
  count?: number,
): Selection | null {
  const match = /^([a-zA-Z0-9_-]{1,110})-a([123])$/.exec(runId);
  return match && ACCOUNT_KEY.test(account) && config.accounts.some((a) => a.key === account)
    ? {
        account,
        batch: match[1]!,
        index: Number(match[2]),
        ...(count === undefined ? {} : { count }),
      }
    : null;
}

// Derivable after a restart without another mutable index. One conversation per brief.
export function legacyPostRef(bot: Bot, post: Post): ScopedThreadRef {
  return {
    environmentId: bot.ref.environmentId,
    threadId: ThreadId.make(`xpost-${bot.ref.projectId}-${post.account}-${post.batch}`),
  };
}

export function postRef(
  bot: Bot,
  post: Post,
  legacy?: { projectId: string; title: string } | null,
): ScopedThreadRef {
  // Old IDs lost the account boundary. The generated chat title retained it.
  if (
    legacy?.projectId === bot.ref.projectId &&
    ((!post.account.includes("-") && !post.batch.includes("-")) ||
      legacy.title.endsWith(` ${post.account}/${post.batch}`))
  ) {
    return legacyPostRef(bot, post);
  }
  return {
    environmentId: bot.ref.environmentId,
    threadId: ThreadId.make(`xpost-${bot.ref.projectId}.${post.account}.${post.batch}`),
  };
}

type Send = NonNullable<ReturnType<typeof buildBotMessageInput>>;
export function postTurn(message: Send, scope: Scope | null): Send {
  if (!scope) return message;
  const { input } = message;
  const { bot, chatRef, run, existing } = scope;
  return {
    environmentId: chatRef.environmentId,
    input: {
      ...input,
      threadId: chatRef.threadId,
      message: {
        ...input.message,
        // oxlint-disable-next-line t3code/no-untranslated-copy -- The writer and postMessage parse this literal prefix.
        text: `X post chat [${run}]\n${input.message.text}`,
      },
      ...(existing
        ? {}
        : {
            bootstrap: {
              createThread: {
                projectId: bot.ref.projectId,
                title: m(msg`X · ${{ post: run.slice(0, -3) }}`),
                modelSelection: input.modelSelection!,
                runtimeMode: "full-access",
                interactionMode: "default",
                branch: null,
                worktreePath: null,
                createdAt: input.createdAt!,
              },
            },
          }),
    },
  };
}

export function postMessage(text: string) {
  return text.replace(/^X post chat \[[a-z0-9_-]{1,40}\/[a-zA-Z0-9_-]{1,110}-a[123]\]\n/, "");
}
