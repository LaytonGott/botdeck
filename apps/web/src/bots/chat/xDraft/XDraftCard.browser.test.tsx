import { BotChatSurface } from "../BotChatSurface";
import { OpenPost, PostScope, postRef } from "./postScope";
import { XPostThread } from "./XPostThread";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { render } from "../../../../test/render";
import { BOTS_THEME } from "../../screen/botsTheme";
import { settleThemeForScreenshot } from "../../screen/settleThemeForScreenshot";
import { makeBot } from "../../testing/fixtures";
import { PostRow, RoundNotifications, XDraftQueue } from "./XDraftQueue";
import { BotMessageBubble } from "../BotMessageBubble";
import type { BotChatMessageItem } from "../botChatItems";
import { parseXWriterConfig, XWRITER_FILE } from "./xWriterConfig";
import { XDraftCard } from "./XDraftCard";
import { parseXDraft } from "./xDraftFence";

const postHistory = vi.hoisted(() => ({
  items: [] as unknown[],
  existing: false,
  // Messages shown in a bot's main chat transcript, when set.
  chat: [] as unknown[],
}));
vi.mock(import("~/state/entities"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useThreadVisibleTurnItems: (ref) => {
      const items = actual.useThreadVisibleTurnItems(ref);
      return ref?.threadId === BOT.chatRef?.threadId && postHistory.items.length
        ? (postHistory.items as typeof items)
        : items;
    },
    useQuietThreadShell: (ref) => {
      const shell = actual.useQuietThreadShell(ref);
      return postHistory.existing && ref?.threadId.startsWith("xpost-") ? BOT.chat : shell;
    },
  };
});
vi.mock(import("../useBotChatItems"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useBotChatItems: (ref) => {
      const state = actual.useBotChatItems(ref);
      if (postHistory.chat.length && !ref.threadId.startsWith("xpost-"))
        return {
          ...state,
          status: "ready" as const,
          items: postHistory.chat as typeof state.items,
        };
      return postHistory.existing && ref.threadId.startsWith("xpost-")
        ? {
            ...state,
            status: "ready" as const,
            items: [message("user", "edit", "Keep the first sentence")],
          }
        : state;
    },
  };
});

// Files in the bot's folder, by path; the card reads them through these mocks.
const files = new Map<string, string>();
const { command, copied, botModel, model, toast, sound, notificationTarget } = vi.hoisted(() => ({
  command: vi.fn(async (_input: unknown) => ({ _tag: "Success" as const })),
  copied: [] as string[],
  toast: vi.fn(),
  sound: vi.fn<() => Promise<void>>(),
  notificationTarget: vi.fn(() => "toast"),
  // What useBotModel returns; null for a bot no model resolves for.
  model: { current: null as unknown },
  // The bot's model: Claude Opus 5.5 on High, while its chat may run another model.
  botModel: {
    instanceId: "claudeAgent",
    model: "claude-opus-5-5",
    options: [{ id: "effort", value: "high" }],
  },
}));

vi.mock("../../screen/useSelectedBot", () => ({ useOpenBot: () => vi.fn() }));
vi.mock(import("~/hooks/useSettings"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    getClientSettings: () => ({
      ...actual.getClientSettings(),
      notificationMode: "notifications-and-sound" as const,
    }),
  };
});
vi.mock(import("~/threadNotifications"), async (original) => ({
  ...(await original()),
  playNotificationSound: sound,
}));
vi.mock("../../rooms/roomNotification", () => ({ roomNotificationTarget: notificationTarget }));
vi.mock(import("../useBotModel"), () => ({ useBotModel: (() => model.current) as never }));
vi.mock(import("~/components/ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: toast } as never };
});

vi.mock(import("@t3tools/client-runtime/state/runtime"), async (original) => ({
  ...(await original()),
  executeAtomQuery: (async (_registry: unknown, target: { input: { relativePath: string } }) => {
    const contents = files.get(target.input.relativePath);
    return {
      _tag: "Success",
      value: { exists: contents !== undefined, truncated: false, contents: contents ?? "" },
    };
  }) as never,
}));
vi.mock(import("~/state/projects"), async (original) => ({
  ...(await original()),
  projectEnvironment: {
    ...(await original()).projectEnvironment,
    readFile: (target: unknown) => target as never,
  },
}));
vi.mock(import("~/state/query"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useEnvironmentQuery: ((target: { input?: { relativePath?: unknown } } | null) => {
      const path = target?.input?.relativePath;
      // Only the card's reads of the bot's folder come from `files`; everything else is the real
      // hook, which runs every time (with null for a file) so the hook order never changes.
      const real = actual.useEnvironmentQuery((typeof path === "string" ? null : target) as never);
      if (typeof path !== "string") return real;
      const contents = files.get(path);
      return {
        isSuccess: true,
        isPending: false,
        error: null,
        data: { exists: contents !== undefined, contents: contents ?? "", truncated: false },
      };
    }) as never,
  };
});
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: () => command }));
vi.mock(import("~/hooks/useCopyToClipboard"), async (original) => ({
  ...(await original()),
  useCopyToClipboard: (() => ({
    copyToClipboard: (value: string) => copied.push(value),
    copyPngToClipboard: () => undefined,
    isCopied: false,
  })) as never,
}));

const BOT = makeBot({ handle: "x-writer", name: "X writer" });
// Shaped like the original writer: drafts and writing memory for one account, drafts only for the other.
const TWO_ACCOUNTS = JSON.stringify({
  accounts: [
    {
      key: "layton",
      name: "Layton",
      handle: "@layton_writer",
      finishing: true,
      writingMemory: true,
    },
    {
      key: "grant",
      name: "Grant",
      handle: "@grant_writer",
      finishing: false,
      writingMemory: false,
    },
  ],
});
const CONFIG = parseXWriterConfig(TWO_ACCOUNTS)!;
function writerOf(open: (post: unknown) => void, config = CONFIG) {
  return { open, config };
}
const RUN_ID = "2026-12-12_124346_complete-ai-automation";
const RUN = `layton/${RUN_ID}`;
const DRAFT = [
  "you can run an AI automation stack for $0/month on a PC you already own:",
  "",
  "1. n8n Community Edition:",
  "self-host it free, then check AI release feeds every 15 minutes",
  "",
  "> flags open weights",
  "> pings your phone",
].join("\n");

function draftFence(rev: number) {
  return `\`\`\`x-draft run=${RUN} rev=${rev} account=layton shape=workflow_breakdown\n${DRAFT}\n\`\`\``;
}

function reply(rev = 1, extra = ""): BotChatMessageItem {
  return {
    kind: "message",
    id: `m${rev}`,
    role: "bot",
    source: "bot",
    at: "2026-12-12T12:00:00.000Z",
    streaming: false,
    attachments: [],
    text: [
      `DRAFT for @layton_writer (workflow_breakdown), run ${RUN}`,
      "",
      draftFence(rev),
      "",
      "FACT GATE: PASS",
      extra,
    ].join("\n"),
  };
}

function message(role: "bot" | "user", id: string, text: string): BotChatMessageItem {
  return {
    kind: "message",
    id,
    role,
    source: role === "bot" ? "bot" : "you",
    at: "2026-12-12T12:00:00.000Z",
    streaming: false,
    attachments: [],
    text,
  };
}

function bubbles(items: BotChatMessageItem[]) {
  return (
    <ol className={cn(BOTS_THEME.chatColumn, "flex flex-col gap-3")}>
      {items.map((item) => (
        <li key={item.id} className="flex min-w-0">
          <BotMessageBubble
            item={item}
            bot={BOT}
            chatRef={BOT.chatRef!}
            cwd={BOT.project.workspaceRoot}
          />
        </li>
      ))}
    </ol>
  );
}

function chat(items: BotChatMessageItem[]) {
  return (
    <div data-testid="chat" className={cn(BOTS_THEME.chatSurface, "h-auto p-4 text-foreground")}>
      {bubbles(items)}
    </div>
  );
}

/** Messages in a configured writer's main chat. */
async function show(...items: BotChatMessageItem[]) {
  await page.viewport(900, 700);
  return render(<OpenPost.Provider value={writerOf(vi.fn())}>{chat(items)}</OpenPost.Provider>);
}

/** The draft card itself, with any of the writer's chat messages under it. */
function cardView(rev = 1, items: BotChatMessageItem[] = []) {
  return (
    <div data-testid="chat" className={cn(BOTS_THEME.chatSurface, "h-auto p-4 text-foreground")}>
      <div className={cn(BOTS_THEME.chatColumn, "flex flex-col gap-3")}>
        <XDraftCard draft={parseXDraft(draftFence(rev))!} bot={BOT} chatRef={BOT.chatRef!} />
      </div>
      {items.length > 0 && (
        <OpenPost.Provider value={writerOf(vi.fn())}>{bubbles(items)}</OpenPost.Provider>
      )}
    </div>
  );
}

async function showCard(rev = 1, items: BotChatMessageItem[] = []) {
  await page.viewport(900, 700);
  return render(cardView(rev, items));
}

/** Fresh bot files, sent messages and clipboard for one test, cleared again when it ends. */
function freshMocks(): Disposable & { refreshed: () => unknown[] } {
  const clear = () => {
    postHistory.items = [];
    postHistory.existing = false;
    postHistory.chat = [];
    files.clear();
    files.set(XWRITER_FILE, TWO_ACCOUNTS);
    command.mockClear();
    toast.mockClear();
    copied.length = 0;
    model.current = botModel;
  };
  clear();
  // The mocked reads are plain targets, not atoms, so refreshes are recorded instead of run.
  const refresh = vi.spyOn(appAtomRegistry, "refresh").mockImplementation(() => undefined);
  return {
    refreshed: () => refresh.mock.calls.map(([target]) => target),
    [Symbol.dispose]: () => {
      refresh.mockRestore();
      clear();
    },
  };
}

function writes(): Array<{ relativePath?: string; contents?: string }> {
  return command.mock.calls.flatMap(([input]) => {
    const target = (input as { input?: { relativePath?: string; contents?: string } }).input;
    return target?.relativePath === undefined ? [] : [target];
  });
}

const DIR = `runs/layton/${RUN_ID}`;

function card(container: Element) {
  return container.querySelector<HTMLElement>(`[data-x-draft="${RUN}"]`)!;
}

function sentTexts(): string[] {
  return command.mock.calls.flatMap(([input]) => {
    const text = (input as { input?: { message?: { text?: string } } }).input?.message?.text;
    return text ? [text] : [];
  });
}

async function capturePost(view: string) {
  if (import.meta.env.VITE_XPOST_CAPTURE !== "1") return;
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await settleThemeForScreenshot();
      await page.screenshot({
        path: `../../../../../../.t3/screenshots/bot-krd4/${view}-${theme}.png`,
      });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("XDraftCard", () => {
  it("finishes the selected revision through the main chat without changing memory", async () => {
    using _mocks = freshMocks();
    const post = { account: "layton", batch: RUN_ID, index: 1, count: 1 } as const;
    const back = vi.fn();
    files.set(DIR + "-a1/draft.txt", DRAFT);
    files.set(DIR + "-a1/run.json", JSON.stringify({ rev: 3 }));
    files.set(DIR + "-a1/draft_v3.txt", "chosen revision");
    await using screen = await render(<XPostThread bot={BOT} post={post} back={back} />);
    await screen.getByRole("button", { name: "Finish post" }).click();
    await vi.waitFor(() => expect(back).toHaveBeenCalledOnce());
    expect(sentTexts()).toEqual(["Finish post " + RUN + "-a1 revision 3"]);
    expect(command.mock.calls[0]![0]).toMatchObject({ input: { threadId: BOT.chatRef!.threadId } });
    expect(writes()).toEqual([]);
  });

  it.each([390, 1000])(
    "keeps writer tools in the header at %i px until requested",
    async (width) => {
      using _mocks = freshMocks();
      await page.viewport(width, 700);
      files.set(
        "accounts/layton/memory_reviews.json",
        JSON.stringify([
          {
            id: "suggestion",
            title: "you guys are overthinking app ideas WAY too much",
            source: RUN,
            local: "The specific app ideas and reference belong to this post.",
            changes: [
              {
                text: "Cut extra qualifiers that narrate obvious habits or sell convenience. Say “all of your prompts” instead of “all the prompts you keep in your notes.”",
                scope: "",
                why: "The shorter version kept the point. The extra details about checking dashboards every morning were unnecessary and sounded unnatural.",
                before: [],
              },
              {
                text: "Choose workflow examples that solve a specific, recognizable problem. If the underlying idea feels contrived or too vague to be useful, replace it instead of polishing it.",
                scope: "workflows, automation, app ideas",
                why: "The earlier examples were still vague after the rewrite. The final draft used specific tasks like exporting bookmarks as markdown.",
                before: [],
              },
              {
                text: "Close workflow posts with a plain call to action readers can understand immediately. Give them something concrete to try.",
                scope: "workflows, closers, CTA",
                why: "An earlier ending left readers guessing about what they were supposed to do next.",
                before: [],
              },
            ],
          },
        ]),
      );
      const writer = makeBot({ handle: "my-writer", name: "My 𝕏 writer" });
      await using screen = await render(
        <div className="flex h-screen">
          <BotChatSurface bot={writer} chatRef={writer.chatRef!} />
        </div>,
      );
      const trigger = screen.getByRole("button", { name: "X writer", exact: true });
      await expect.element(trigger).toBeVisible();
      expect(trigger.element().closest("header")).toBeTruthy();
      expect(trigger.element().querySelector("[data-writer-pending]")).toBeTruthy();
      expect(screen.container.textContent).not.toContain("Post chats");
      expect(screen.container.textContent).not.toContain("0/40");
      expect(screen.container.textContent).not.toContain(
        "Cut extra qualifiers that narrate obvious habits",
      );
      const composer = screen.getByRole("textbox").element();
      const position = composer.getBoundingClientRect().top;
      async function capture(view: string) {
        if (import.meta.env.VITE_XPOST_CAPTURE === "1") {
          await settleThemeForScreenshot();
          await page.screenshot({
            path: `../../../../../../.t3/screenshots/xdraft/writer-${width}-${view}.png`,
          });
        }
      }
      await capture("closed");
      await trigger.click();
      await expect.element(page.getByRole("button", { name: /Post chats/ })).toBeVisible();
      await capture("menu");
      await page.getByRole("button", { name: /Writing memory/ }).click();
      await expect
        .element(page.getByText(/Cut extra qualifiers that narrate obvious habits/))
        .toBeVisible();
      const popup = page.getByRole("dialog", { name: "Writing memory" }).element();
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      try {
        for (const dark of [false, true]) {
          root.classList.toggle("dark", dark);
          await capture(dark ? "review-dark" : "review");
          const style = getComputedStyle(popup.querySelector("[data-writer-content]")!);
          expect(style.backgroundColor).not.toContain("rgba(");
          expect(style.backgroundColor).not.toContain(" / ");
          expect(style.backdropFilter).toBe("none");
        }
      } finally {
        root.classList.toggle("dark", wasDark);
      }
      await vi.waitFor(() => {
        expect(popup.clientWidth).toBeGreaterThan(320);
        expect(popup.scrollWidth).toBeLessThanOrEqual(popup.clientWidth + 1);
        expect(popup.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      });
      expect(popup.dataset.slot).toBe("dialog-popup");
      const approve = page.getByRole("button", { name: "Approve (3)" });
      const why = page.getByText(/The shorter version kept/);
      await expect.element(why).not.toBeVisible();
      await page.getByText("Why?", { exact: true }).first().click();
      await expect.element(why).toBeVisible();
      await page.getByText("Why?", { exact: true }).last().click();
      await page.getByText("This post only", { exact: true }).click();
      await expect.element(approve).toBeVisible();
      const rect = approve.element().getBoundingClientRect();
      expect(rect.bottom).toBeLessThanOrEqual(700);
      expect(
        approve
          .element()
          .contains(
            document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
          ),
      ).toBe(true);
      expect(composer.getBoundingClientRect().top).toBe(position);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await userEvent.keyboard("{Escape}");
      await expect
        .element(page.getByRole("dialog", { name: "Writing memory" }))
        .not.toBeInTheDocument();
      await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
      expect(writes()).toEqual([]);
    },
  );

  it("only saves the checked, edited memory after approval and rejects stale file writes", async () => {
    using _mocks = freshMocks();
    const library = "accounts/layton/writing_memory.json";
    const reviews = "accounts/layton/memory_reviews.json";
    const entry = { id: "a", text: "Original preference", scope: "" };
    files.set(library, JSON.stringify({ items: [entry], resolved: [] }));
    files.set(
      reviews,
      JSON.stringify([
        {
          id: "r",
          title: "Selected post",
          source: RUN,
          local: "One topic",
          changes: [
            {
              text: "Updated preference",
              scope: "workflow",
              why: "Two similar edits",
              before: [entry],
            },
            { text: "Second preference", scope: "", why: "Another edit", before: [] },
          ],
        },
      ]),
    );
    await using screen = await render(<XDraftQueue bot={BOT} chatRef={BOT.chatRef!} />);
    await screen.getByRole("button", { name: "X writer", exact: true }).click();
    await page.getByRole("button", { name: /Writing memory/ }).click();
    expect(writes()).toEqual([]);
    await page.getByRole("checkbox", { name: "Second preference" }).click();
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    await page.getByRole("textbox", { name: "Preference", exact: true }).fill("Chosen wording");
    expect(writes()).toEqual([]);
    await page.getByRole("button", { name: "Approve (1)" }).click();
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.relativePath).toBe(library);
    expect(JSON.parse(writes()[0]!.contents!)).toEqual({
      items: [{ id: "r-0", text: "Chosen wording", scope: "workflow" }],
      resolved: ["r"],
    });
    files.set(library, writes()[0]!.contents!);
    await page.getByRole("button", { name: "Dismiss" }).click();
    await vi.waitFor(() => expect(toast).toHaveBeenCalled());
    expect(writes()).toHaveLength(1);
  });

  it("dismisses a review without adding a preference", async () => {
    using _mocks = freshMocks();
    files.set(
      "accounts/layton/memory_reviews.json",
      JSON.stringify([
        {
          id: "r",
          title: "Review",
          source: RUN,
          changes: [{ text: "Suggestion", scope: "", why: "An edit", before: [] }],
        },
      ]),
    );
    await using screen = await render(<XDraftQueue bot={BOT} chatRef={BOT.chatRef!} />);
    await screen.getByRole("button", { name: "X writer", exact: true }).click();
    await page.getByRole("button", { name: /Writing memory/ }).click();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    expect(JSON.parse(writes()[0]!.contents!)).toEqual({ items: [], resolved: ["r"] });
  });

  it.each([false, true])(
    "opens with the matching original message and no new turn (existing %s)",
    async (existing) => {
      using _mocks = freshMocks();
      await page.viewport(900, 700);
      const post = { account: "layton", batch: RUN_ID, index: 1, count: 1 } as const;
      const text = "recreate this for my audience\n\nkeep the example\nhttps://example.com/post";
      const fence = "~~~x-draft run=" + RUN + "-a1 rev=1 count=1\n" + DRAFT + "\n~~~";
      const dir = DIR + "-a1";
      files.set(dir + "/brief.txt", "Extra source material used by the writer");
      files.set(dir + "/draft.txt", DRAFT);
      files.set(dir + "/run.json", '{"rev":1}');
      postHistory.existing = existing;
      postHistory.items = [
        { item: { type: "user_message", runId: "one", text, attachments: [] } },
        {
          item: { type: "user_message", runId: "else", text: "Unrelated prompt", attachments: [] },
        },
        { item: { type: "assistant_message", runId: "one", text: fence } },
        { item: { type: "user_message", runId: "later", text: "Another edit", attachments: [] } },
        {
          item: {
            type: "assistant_message",
            runId: "later",
            text: fence.replace("rev=1", "rev=2"),
          },
        },
      ];
      await using screen = await render(
        <div
          data-testid="prompt-chat"
          className="flex h-[680px] flex-col bg-background text-foreground"
        >
          <XPostThread bot={BOT} post={post} back={() => {}} />
        </div>,
      );
      const prompt = screen.container.querySelector('[data-bubble-block="user"]')!;
      expect(prompt.textContent).toBe(text);
      expect(prompt.querySelector("a")?.href).toBe("https://example.com/post");
      const draft = screen.container.querySelector("[data-post-message]")!;
      expect(prompt.compareDocumentPosition(draft) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.container.textContent).not.toMatch(
        /Extra source|Unrelated prompt|Another edit/,
      );
      if (existing) expect(screen.container.textContent).toContain("Keep the first sentence");
      if (import.meta.env.VITE_XPOST_CAPTURE === "1") {
        await settleThemeForScreenshot();
        await page.screenshot({
          path:
            "../../../../../../.t3/screenshots/xdraft/prompt-" +
            (existing ? "reopen" : "new") +
            ".png",
          element: screen.getByTestId("prompt-chat"),
        });
      }
      expect(sentTexts()).toEqual([]);
      expect(writes()).toEqual([]);
    },
  );

  it("keeps one composer on narrow screens and sends a normal reply to the selected post", async () => {
    using _mocks = freshMocks();
    await page.viewport(390, 740);
    const post = { account: "grant", batch: "2026-12-15_170000_mobile", index: 1 } as const;
    const run = post.account + "/" + post.batch;
    for (const i of [1, 2, 3]) {
      files.set("runs/" + run + "-a" + i + "/draft.txt", DRAFT);
      files.set(
        "runs/" + run + "-a" + i + "/brief.txt",
        "How to run your first workflow locally\n\nStep " + i,
      );
    }
    await using screen = await render(
      <div className="flex h-[720px] flex-col">
        <XPostThread bot={BOT} post={post} back={() => {}} />
      </div>,
    );
    expect(screen.container.querySelectorAll("textarea")).toHaveLength(1);
    expect(screen.container.scrollWidth).toBeLessThanOrEqual(390);
    await screen.getByRole("button", { name: "Next draft" }).click();
    expect(screen.container.querySelector('[data-bubble-block="user"]')?.textContent).toBe(
      "How to run your first workflow locally\n\nStep 2",
    );
    await screen.getByRole("textbox").fill("keep the opener and cut the last line");
    await screen.getByRole("button", { name: "Send", exact: true }).click();
    await vi.waitFor(() =>
      expect(sentTexts()).toEqual([
        "X post chat [" + run + "-a2]\nkeep the opener and cut the last line",
      ]),
    );
    expect(command.mock.calls[0]?.[0]).toMatchObject({
      input: { threadId: postRef(BOT, post).threadId },
    });
    expect(writes()).toEqual([]);
    await page.viewport(900, 700);
  });

  it("copies the post itself for both revision replies and draft fences", async () => {
    using _mocks = freshMocks();
    const run = RUN + "-a1";
    const scope = { bot: BOT, chatRef: BOT.chatRef!, run, existing: true };
    files.set("runs/" + run + "/draft_v2.txt", DRAFT);
    files.set("runs/" + run + "/draft_v3.txt", "Latest revision");
    const source = "X post chat [" + run + "]\nKeep it short";
    await using screen = await render(
      <PostScope.Provider value={scope}>
        {chat([
          message("user", "ask", source),
          message("bot", "before", "Updated " + run + " to revision 2."),
          message("bot", "after", "```x-draft run=" + run + " rev=3\nLatest revision\n```"),
        ])}
      </PostScope.Provider>,
    );
    expect(screen.container.querySelectorAll("[data-post-message]")).toHaveLength(2);
    expect(screen.container.textContent).not.toMatch(
      /Updated layton|X post chat|Voice feel|Save Rating/,
    );
    using _clipboard = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockImplementation(async (value) => {
        copied.push(value);
      });
    const copies = screen.getByRole("button", { name: "Copy", exact: true });
    await copies.nth(0).click();
    await copies.nth(1).click();
    await vi.waitFor(() => expect(copied).toEqual([DRAFT, "Latest revision"]));
  });

  it.each([1, 2])(
    "opens a %i-draft round from chat and queue with only real drafts",
    async (count) => {
      using _mocks = freshMocks();
      const batch = "2026-12-16_count_" + count;
      const open = vi.fn();
      const post = { account: "layton", batch, count, index: 1 } as const;
      const run = "layton/" + batch + "-a1";
      const body = "```x-draft run=" + run + " rev=1 count=" + count + "\n" + DRAFT + "\n```";
      files.set("runs/queue.jsonl", JSON.stringify({ account: "layton", batch, count }) + "\n");
      files.set("runs/" + run + "/draft.txt", "First draft\nMore detail");
      files.set("runs/" + run + "/brief.txt", "One post");
      if (count === 2) files.set("runs/layton/" + batch + "-a2/draft.txt", "Second draft");
      await using screen = await render(
        <OpenPost.Provider value={writerOf(open)}>
          {chat([message("bot", "round", body)])}
        </OpenPost.Provider>,
      );
      await screen.getByRole("button", { name: /Open post chat/ }).click();
      expect(open).toHaveBeenLastCalledWith(post);
      expect(screen.container.textContent).not.toContain("3 drafts");
      await screen.rerender(
        <OpenPost.Provider value={writerOf(open)}>
          <XDraftQueue bot={BOT} chatRef={BOT.chatRef!} />
        </OpenPost.Provider>,
      );
      await screen.getByRole("button", { name: "X writer", exact: true }).click();
      await page.getByRole("button", { name: /Post chats/ }).click();
      await page.getByRole("button", { name: /First draft/ }).click();
      expect(open).toHaveBeenCalledTimes(2);
      expect(open).toHaveBeenLastCalledWith(post);
      await screen.rerender(<XPostThread bot={BOT} post={post} back={() => {}} />);
      await expect.element(screen.getByText("First draft", { exact: true })).toBeVisible();
      expect(screen.container.querySelector("[data-post-message]")?.textContent).toBe(
        "First draft\nMore detail",
      );
      if (count === 1) {
        expect(screen.container.querySelector('[aria-label="Next draft"]')).toBeNull();
        expect(screen.container.querySelector('[aria-label="Previous draft"]')).toBeNull();
        expect(screen.container.textContent).not.toContain("1 /");
        await expect
          .element(screen.getByRole("button", { name: "Copy", exact: true }))
          .toBeVisible();
        await screen.getByRole("textbox").fill("Give me another hook");
        await screen.getByRole("button", { name: "Send", exact: true }).click();
        await vi.waitFor(() =>
          expect(sentTexts()).toEqual(["X post chat [" + run + "]\nGive me another hook"]),
        );
      } else {
        const next = screen.getByRole("button", { name: "Next draft" });
        await next.click();
        await expect.element(screen.getByText("Second draft")).toBeVisible();
        await expect.element(next).toBeDisabled();
      }
    },
  );

  it("collapses a production round and keeps edits and tests in its post chat", async () => {
    using _mocks = freshMocks();
    await page.viewport(1260, 820);
    const batch = "2026-12-15_140000_agent_tools_0345";
    const account = "layton";
    const open = vi.fn();
    const back = vi.fn();
    const post = { account: "layton", batch, index: 1 } as const;
    const run = account + "/" + batch + "-a1";
    const path = "runs/" + run;
    const body = [1, 2, 3]
      .map((n) => {
        files.set(
          "runs/layton/" + batch + "-a" + n + "/draft.txt",
          n === 1 ? DRAFT : "Alternative " + n,
        );
        return "```x-draft run=layton/" + batch + "-a" + n + " rev=1\n" + DRAFT + "\n```";
      })
      .join("\n\n");
    files.set(path + "/brief.txt", "Build a local AI automation stack");
    files.set(path + "/run.json", '{"rev":2,"fenced":1}');
    files.set(path + "/draft_v2.txt", DRAFT + "\n\nNew ending.");
    files.set(
      "accounts/layton/prompt.json",
      JSON.stringify({ system_prompt: "Original prompt", prompt_history: [] }),
    );
    const thread = () => (
      <div data-testid="post" className="flex h-[780px] flex-col bg-background text-foreground">
        <XPostThread bot={BOT} post={post} back={back} />
      </div>
    );
    await using screen = await render(
      <OpenPost.Provider value={writerOf(open)}>
        {chat([message("bot", "bundle", body)])}
      </OpenPost.Provider>,
    );
    expect(screen.container.querySelectorAll("[data-x-draft]")).toHaveLength(0);
    await screen.getByRole("button", { name: /Open post chat/ }).click();
    expect(open).toHaveBeenCalledWith(post);
    await screen.rerender(thread());
    expect(sentTexts()).toEqual([]);
    expect(screen.container.querySelectorAll("textarea")).toHaveLength(1);
    expect(screen.container.querySelector("[data-x-draft]")).toBeNull();
    expect(screen.container.textContent).not.toMatch(
      /Save Rating|Voice feel|Save Final|Remember anything|Review this edit/,
    );
    using _clipboard = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockImplementation(async (value) => {
        copied.push(value);
      });
    await screen.getByRole("button", { name: "Copy", exact: true }).click();
    await vi.waitFor(() => expect(copied).toEqual([DRAFT + "\n\nNew ending."]));
    await screen.getByRole("button", { name: "Next draft" }).click();
    await expect.element(screen.getByText("Alternative 2")).toBeVisible();
    await screen.getByRole("button", { name: "Previous draft" }).click();
    if (import.meta.env.VITE_XPOST_CAPTURE === "1") {
      await settleThemeForScreenshot();
      await page.screenshot({
        path: "../../../../../../.t3/screenshots/xdraft/post-chat.png",
        element: screen.getByTestId("post"),
      });
    }
    await screen.getByRole("button", { name: "Preferences" }).click();
    await screen.getByRole("button", { name: "Review this edit" }).click();
    expect(sentTexts()).toEqual(["X post chat [" + run + "]\nReview this edit"]);
    const first = (
      command.mock.calls[0]![0] as {
        input: { threadId: string; bootstrap: { createThread: { title: string } } };
      }
    ).input;
    expect(first.threadId).toBe(postRef(BOT, post).threadId);
    expect(first.threadId).not.toBe(BOT.chatRef!.threadId);
    expect(first.bootstrap.createThread.title).toContain(batch);
    const lesson = {
      id: "local",
      updated: "one",
      old: "Original prompt",
      proposed: "Proposed prompt",
      reason: "This change affects how the example reads.",
      rev: 2,
      final: null,
      version: 0,
      run,
    };
    files.set(path + "/lesson.json", JSON.stringify(lesson));
    await screen.rerender(thread());
    await expect.element(screen.getByRole("button", { name: "Test here" })).toBeVisible();
    expect(screen.container.textContent).not.toContain("Approve for");
    await screen.getByRole("button", { name: "Test here" }).click();
    expect(sentTexts().at(-1)).toBe("X post chat [" + run + "]\nTest this edit local");
    expect(writes()).toEqual([]);
    files.set(
      path + "/lesson.json",
      JSON.stringify({
        ...lesson,
        updated: "two",
        tested: "Proposed prompt",
        preview: { before: ["Old A", "Old B", "Old C"], after: ["New A", "New B", "New C"] },
      }),
    );
    await screen.rerender(thread());
    await screen.getByRole("button", { name: "Pair 2" }).click();
    await expect.element(screen.getByText("New B")).toBeVisible();
    files.set(
      path + "/lesson.json",
      JSON.stringify({
        ...lesson,
        updated: "three",
        tested: "Proposed prompt",
        preview: { count: 1, before: ["Current single"], after: ["Proposed single"] },
      }),
    );
    await screen.rerender(thread());
    await expect.element(screen.getByText("Proposed single")).toBeVisible();
    expect(screen.container.textContent).not.toContain("Pair 1");
    await expect
      .element(screen.getByRole("button", { name: "Approve for @layton_writer" }))
      .toBeVisible();
    await userEvent.type(screen.getByRole("textbox", { name: "Proposed prompt" }), " changed");
    expect(screen.container.textContent).not.toContain("Approve for");
    expect(writes()).toEqual([]);
    await screen.getByRole("textbox", { name: "Proposed prompt" }).fill("Proposed prompt");
    files.set(path + "/run.json", '{"rev":3}');
    await screen.getByRole("button", { name: "Approve for @layton_writer" }).click();
    await vi.waitFor(() => expect(toast).toHaveBeenCalled());
    expect(writes()).toEqual([]);
    files.set(path + "/run.json", '{"rev":2,"fenced":1}');
    await screen.getByRole("button", { name: "Approve for @layton_writer" }).click();
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.relativePath).toBe("accounts/layton/prompt.json");
    expect(JSON.parse(writes()[0]!.contents!)).toMatchObject({
      system_prompt: "Proposed prompt",
      prompt_history: [{ system_prompt: "Original prompt", source: run }],
    });
    await screen.getByRole("button", { name: "Main chat" }).click();
    expect(back).toHaveBeenCalledOnce();
  });

  it("sends its messages to the chat on the bot's model and effort", async () => {
    using _mocks = freshMocks();
    files.set(`${DIR}/run.json`, '{"rev": 1, "fenced": 1}');
    await using screen = await showCard();

    await userEvent.type(
      screen.getByRole("textbox", { name: "Ask for a change" }),
      "shorter{Enter}",
    );

    const turns = command.mock.calls.flatMap(([input]) => {
      const turn = (input as { input?: { message?: unknown; modelSelection?: unknown } }).input;
      return turn?.message ? [turn] : [];
    });
    expect(turns).toHaveLength(1);
    expect(turns[0]!.modelSelection).toEqual(botModel);
  });

  it("sends nothing and writes nothing while the bot has no model, keeping the note", async () => {
    using _mocks = freshMocks();
    model.current = null;
    files.set(`${DIR}/run.json`, '{"rev": 1, "fenced": 1}');
    await using screen = await showCard();
    const note = screen.getByRole("textbox", { name: "Ask for a change" });

    await userEvent.type(note, "shorter{Enter}");
    await screen.getByRole("button", { name: "Save Final" }).click();

    expect(command).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        title: "Message not sent",
        description: "Pick a model for X writer first.",
      }),
    );
    await expect.element(note).toHaveValue("shorter");
  });

  it("keeps the draft's exact newlines on the card", async () => {
    using _mocks = freshMocks();
    await using screen = await showCard();
    const box = card(screen.container).querySelector("[data-x-draft-text]")!;
    expect(box.textContent).toBe(DRAFT);
    expect(getComputedStyle(box).whiteSpace).toBe("pre-wrap");
  });

  it("turns only the writer's x-draft fence into a post", async () => {
    using _mocks = freshMocks();
    await using screen = await show(reply(1, "\n```text\nkeep me as code\n```"));
    // Any other code block, even in the same message, stays a code block.
    expect(screen.container.querySelectorAll("[data-post-message]")).toHaveLength(1);
    await expect.element(screen.getByText("keep me as code")).toBeVisible();
    expect(screen.container.textContent).not.toContain("x-draft run=");
  });

  it("edits in place and saves the edited text as the final", async () => {
    using _mocks = freshMocks();
    await using screen = await showCard();
    await expect.element(screen.getByRole("button", { name: "Save as Exemplar" })).toBeDisabled();
    await screen.getByRole("button", { name: "Edit" }).click();
    const field = screen.getByRole("textbox", { name: "Edit the draft" });
    await expect.element(field).toHaveValue(DRAFT);
    await userEvent.clear(field);
    await userEvent.type(field, "shorter hook{Enter}{Enter}> one line");
    await screen.getByRole("button", { name: "Save Final" }).click();

    const final = "shorter hook\n\n> one line";
    expect(copied).toEqual([final]);
    const write = command.mock.calls
      .map(([input]) => input as { input?: { relativePath?: string; contents?: string } })
      .find((input) => input.input?.relativePath !== undefined);
    expect(write?.input).toMatchObject({
      cwd: BOT.project.workspaceRoot,
      relativePath: `inbox/finals/${RUN_ID}.txt`,
      contents: `${final}\n`,
    });
    expect(sentTexts()).toEqual([`Save final for run ${RUN} (revision 1)`]);
  });

  it("offers Save as Exemplar only for the saved final, never an unsaved edit", async () => {
    using _mocks = freshMocks();
    files.set(`runs/layton/${RUN_ID}/final.txt`, "the saved final\n");
    files.set(`runs/layton/${RUN_ID}/run.json`, '{"rev": 1}');
    await using screen = await showCard();
    expect(card(screen.container).querySelector("[data-x-draft-text]")!.textContent).toBe(
      "the saved final",
    );
    await expect.element(screen.getByText("Final saved", { exact: true })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Saved" })).toBeDisabled();

    const exemplar = screen.getByRole("button", { name: "Save as Exemplar" });
    await expect.element(exemplar).toBeEnabled();
    await screen.getByRole("button", { name: "Edit" }).click();
    await userEvent.type(screen.getByRole("textbox", { name: "Edit the draft" }), " plus");
    await expect.element(exemplar).toBeDisabled();
    await expect.element(screen.getByRole("button", { name: "Save Final" })).toBeEnabled();

    await userEvent.clear(screen.getByRole("textbox", { name: "Edit the draft" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Edit the draft" }),
      "the saved final",
    );
    await exemplar.click();
    expect(sentTexts()).toEqual([`Save run ${RUN} as an exemplar`]);
  });

  it("marks a saved exemplar and folds an older copy of the run", async () => {
    using _mocks = freshMocks();
    files.set(`runs/layton/${RUN_ID}/final.txt`, "the saved final\n");
    files.set(`runs/layton/${RUN_ID}/run.json`, '{"rev": 3}');
    files.set(
      "accounts/layton/exemplars.json",
      JSON.stringify({
        posts: [{ id: `own-${RUN_ID}`, shape: "workflow_breakdown", post: "the saved final" }],
      }),
    );
    await using newest = await showCard(3);
    await expect.element(newest.getByText("Final saved · Exemplar")).toBeVisible();
    await expect.element(newest.getByRole("button", { name: "Save as Exemplar" })).toBeDisabled();
    newest.unmount();

    await using older = await showCard(2);
    expect(card(older.container).hasAttribute("data-x-draft-older")).toBe(true);
    expect(card(older.container).querySelector("[data-x-draft-text]")).toBeNull();
    await expect
      .element(older.getByText("Revision 2 · the draft below has the newest version"))
      .toBeVisible();
    await older.getByRole("button", { name: "Show" }).click();
    expect(card(older.container).querySelector("[data-x-draft-text]")!.textContent).toBe(DRAFT);
  });

  it("keeps the time visible when the post title arrives", async () => {
    using _mocks = freshMocks();
    const post = { account: "layton", batch: "2026-12-17_093000_title", index: 1, count: 1 };
    await using screen = await render(<XPostThread bot={BOT} post={post} back={() => {}} />);
    const header = screen.container.querySelector("[data-x-post-account]")!.parentElement!;
    expect(header.textContent).toContain("09:30");
    files.set("runs/layton/" + post.batch + "-a1/draft.txt", "First line\nBody");
    await screen.rerender(<XPostThread bot={{ ...BOT }} post={{ ...post }} back={() => {}} />);
    expect(header.textContent).toContain("09:30");
    expect(header.textContent).toContain("\u00b7First line");
    expect(header.textContent).not.toContain("Body");
  });

  it("reserves the same handle slot for a mixed queue even before a handle resolves", async () => {
    using _mocks = freshMocks();
    await using screen = await render(
      <div className="w-96">
        <PostRow
          bot={BOT}
          round={{ account: "layton", batch: "2026-12-17_103000" }}
          showHandle
          handle="@layton_writer"
          onSelect={() => {}}
        />
        <PostRow
          bot={BOT}
          round={{ account: "grant", batch: "2026-12-17_113000" }}
          showHandle
          handle={undefined}
          onSelect={() => {}}
        />
      </div>,
    );
    const first = screen.getByText("10:30").element();
    const second = screen.getByText("11:30").element();
    expect(first.getBoundingClientRect().left).toBe(second.getBoundingClientRect().left);
    expect(second.previousElementSibling?.textContent).toBe("");
    expect(second.previousElementSibling?.clientWidth).toBe(
      first.previousElementSibling?.clientWidth,
    );
  });

  it("opens a three-draft queue, revisits the selected draft and returns to writing memory", async () => {
    using _mocks = freshMocks();
    await page.viewport(1277, 736);
    const writer = makeBot({ handle: "my-writer", name: "X Writer" });
    const drafts = [
      "What happens when two agents edit the same file?",
      "My entire video workflow runs from a folder on my desktop.",
      "I turned my bookmarks into a searchable library.",
    ];
    const longHandle = "@daily_automation_digest";
    files.set(XWRITER_FILE, TWO_ACCOUNTS.replace("@grant_writer", longHandle));
    const rounds = drafts.map((title, i) => {
      const batch = "2026-12-17_1" + i + "3000_tools";
      const account = i === 2 ? "grant" : "layton";
      const path = `runs/${account}/${batch}`;
      files.set(path + "-a1/draft.txt", title);
      files.set(path + "-a2/draft.txt", DRAFT);
      files.set(path + "-a3/draft.txt", "Another angle");
      files.set(path + "-a2/brief.txt", "Write a post about building a local automation stack.");
      return JSON.stringify({ batch, account, count: 3 });
    });
    files.set("runs/queue.jsonl", rounds.join("\n"));
    files.set(
      "accounts/layton/writing_memory.json",
      JSON.stringify({
        resolved: [],
        items: [
          { id: "1", text: "Lead with the result and show how you got there.", scope: "" },
          { id: "2", text: "Include a concrete example readers can try.", scope: "tutorials" },
        ],
      }),
    );
    await using screen = await render(
      <div className="flex h-screen bg-background text-foreground">
        <BotChatSurface bot={writer} chatRef={writer.chatRef!} />
      </div>,
    );
    const trigger = screen.getByRole("button", { name: "X writer", exact: true });
    async function openQueue() {
      await trigger.click();
      await page.getByRole("button", { name: /Post chats/ }).click();
      for (const title of drafts)
        await expect.element(page.getByText(title, { exact: true })).toBeVisible();
    }
    await openQueue();
    await capturePost("queue");
    const handle = page.getByText(longHandle, { exact: true }).element();
    expect(handle.scrollWidth).toBeGreaterThan(handle.clientWidth);
    expect(getComputedStyle(handle).textOverflow).toBe("ellipsis");
    await page.getByText(drafts[0]!, { exact: true }).click();
    await screen.getByRole("button", { name: "Next draft" }).click();
    await expect.element(screen.getByText("2 / 3")).toBeVisible();
    await expect.element(screen.getByText(drafts[0]!, { exact: true })).toBeVisible();
    const header = screen.container.querySelector("[data-x-post-account]")!.parentElement!;
    expect(header.textContent).toContain("10:30");
    expect(header.textContent).toContain("\u00b7" + drafts[0]);
    await capturePost("thread");
    await screen.getByRole("button", { name: "Main chat" }).click();
    await openQueue();
    await page.getByText(drafts[0]!, { exact: true }).click();
    await expect.element(screen.getByText("2 / 3")).toBeVisible();
    await screen.getByRole("button", { name: "Main chat" }).click();
    await trigger.click();
    await page.getByRole("button", { name: /Writing memory/ }).click();
    await expect.element(page.getByText(/Lead with the result/)).toBeVisible();
    await capturePost("memory");
  });

  it("deduplicates repeated queue lines without merging accounts with the same batch", async () => {
    using _mocks = freshMocks();
    const key = `x-writer:ping:${BOT.ref.environmentId}:${BOT.ref.projectId}`;
    localStorage.removeItem(key);
    try {
      const line = (account: string) => JSON.stringify({ account, batch: "shared-time" });
      localStorage.setItem(key, "layton/start");
      files.set(
        "runs/queue.jsonl",
        [
          JSON.stringify({ account: "layton", batch: "start" }),
          line("layton"),
          line("layton"),
          line("grant"),
        ].join("\n"),
      );
      await using screen = await render(<RoundNotifications bot={BOT} />);
      expect(toast).toHaveBeenCalledTimes(2);
      await screen.rerender(<RoundNotifications bot={{ ...BOT }} />);
      expect(toast).toHaveBeenCalledTimes(2);
    } finally {
      localStorage.removeItem(key);
    }
  });

  it.each([
    { last: null, target: "toast" },
    { last: null, target: "desktop" },
    { last: "layton/expired", target: "toast" },
  ])(
    "silently catches up from $last and pings once via $target for a new round",
    async ({ last, target }) => {
      notificationTarget.mockReturnValue(target);
      using _mocks = freshMocks();
      const key = `x-writer:ping:${BOT.ref.environmentId}:${BOT.ref.projectId}`;
      if (last) localStorage.setItem(key, last);
      else localStorage.removeItem(key);
      const desktop = vi.fn();
      vi.stubGlobal("Notification", desktop);
      sound.mockClear();
      try {
        const history = ["one", "two", "three"]
          .map((batch) => JSON.stringify({ account: "layton", batch }))
          .join("\n");
        files.set("runs/queue.jsonl", history);
        await using screen = await render(<RoundNotifications bot={BOT} />);
        expect(localStorage.getItem(key)).toBe("layton/three");
        expect(toast).not.toHaveBeenCalled();
        expect(desktop).not.toHaveBeenCalled();
        expect(sound).not.toHaveBeenCalled();
        files.set(
          "runs/queue.jsonl",
          history + "\n" + JSON.stringify({ account: "layton", batch: "manual", count: 1 }),
        );
        await screen.rerender(<RoundNotifications bot={{ ...BOT }} />);
        await screen.rerender(<RoundNotifications bot={{ ...BOT }} />);
        expect(sound).toHaveBeenCalledTimes(1);
        expect(desktop).toHaveBeenCalledTimes(target === "desktop" ? 1 : 0);
        expect(toast).toHaveBeenCalledTimes(target === "toast" ? 1 : 0);
        if (target === "toast") {
          expect(toast).toHaveBeenCalledWith(
            expect.objectContaining({
              title: "New X post ready",
              description: "@layton_writer · Open post chat",
            }),
          );
        }
      } finally {
        notificationTarget.mockReturnValue("toast");
        vi.unstubAllGlobals();
        localStorage.removeItem(key);
      }
    },
  );

  it.each([390, 1000])(
    "shows post history and rules as minimal dialogs at %i px",
    async (width) => {
      using _mocks = freshMocks();
      await page.viewport(width, 700);
      const examples = [
        "you guys are overthinking app ideas WAY too much",
        "What happens when two agents edit the same file?",
        "how to turn your X bookmarks into a searchable library",
        "my entire video workflow runs from a folder on my desktop",
        "the first thing to check when your agent forgets a decision",
        "a one-page dashboard for your AI tools",
      ];
      const rounds = Array.from({ length: 11 }, (_, i) => {
        const batch = `2026-12-${i < 8 ? "15" : "16"}_${String(i + 9).padStart(2, "0")}2611_example`;
        files.set(`runs/layton/${batch}-a1/draft.txt`, examples[(10 - i) % examples.length]!);
        return JSON.stringify({ account: "layton", batch, count: 1 });
      });
      files.set("runs/queue.jsonl", rounds.join("\n"));
      files.set(
        "accounts/layton/prompt.json",
        JSON.stringify({
          system_prompt: "Write X posts for @layton_writer.",
          prompt_history: [{ system_prompt: "Earlier" }],
        }),
      );
      files.set("accounts/layton/never_write.md", "An existing guardrail");
      files.set(
        "accounts/grant/prompt.json",
        JSON.stringify({ system_prompt: "Grant draft", prompt_history: [] }),
      );
      await using screen = await render(<XDraftQueue bot={BOT} chatRef={BOT.chatRef!} />);
      const trigger = screen.getByRole("button", { name: "X writer", exact: true });
      async function openSection(name: string) {
        await trigger.click();
        await page.getByRole("button", { name: new RegExp(name) }).click();
        const dialog = page.getByRole("dialog", { name, exact: true });
        await expect.element(dialog).toBeVisible();
        const el = dialog.element();
        expect(el.dataset.slot).toBe("dialog-popup");
        expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth + 1);
        expect(el.getBoundingClientRect().width).toBeLessThan(width);
        return dialog;
      }
      async function capture(view: string) {
        if (import.meta.env.VITE_XPOST_CAPTURE === "1") {
          await settleThemeForScreenshot();
          await page.screenshot({
            path: `../../../../../../.t3/screenshots/xdraft/writer-${width}-${view}.png`,
          });
        }
      }
      const queue = await openSection("Post chats");
      expect(queue.element().querySelectorAll("h3")).toHaveLength(2);
      expect(queue.element().textContent).not.toContain("_example");
      await capture("chats");
      await page.getByRole("button", { name: "Older" }).click();
      await expect.element(page.getByRole("button", { name: "Older" })).not.toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      await expect.element(queue).not.toBeInTheDocument();
      const rules = await openSection("Writer rules");
      const editor = page.getByRole("textbox", { name: "System prompt" });
      await expect.element(editor).toHaveValue("Write X posts for @layton_writer.");
      await capture("rules");
      await page.getByText("Guardrails", { exact: true }).click();
      await expect.element(page.getByText("An existing guardrail")).toBeVisible();
      await page.getByRole("button", { name: "@grant_writer" }).click();
      await expect.element(editor).toHaveValue("Grant draft");
      await editor.fill("Revised draft");
      await expect.element(page.getByText("Old", { exact: true })).toBeVisible();
      expect(rules.element().querySelectorAll("textarea")).toHaveLength(1);
      await capture("rules-edit");
      await userEvent.keyboard("{Escape}");
      await expect.element(rules).not.toBeInTheDocument();
      expect(writes()).toHaveLength(0);
      expect(sentTexts()).toHaveLength(0);
    },
  );

  it("does not overwrite newer writer rules with an edit opened before the change", async () => {
    using _mocks = freshMocks();
    const path = "accounts/layton/prompt.json";
    files.set(path, JSON.stringify({ system_prompt: "Original", prompt_history: [] }));
    await using screen = await render(<XDraftQueue bot={BOT} chatRef={BOT.chatRef!} />);
    await screen.getByRole("button", { name: "X writer", exact: true }).click();
    await page.getByRole("button", { name: "Writer rules" }).click();
    await page.getByRole("textbox", { name: "System prompt" }).fill("My update");
    files.set(path, JSON.stringify({ system_prompt: "Changed elsewhere", prompt_history: [] }));
    await page.getByRole("button", { name: "Approve" }).click();
    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Could not save prompt" }),
      ),
    );
    expect(writes()).toHaveLength(0);
  });

  it("opens archived post chats, reviews a proposal and rolls back only on request", async () => {
    using _mocks = freshMocks();
    const path = "accounts/layton/prompt.json";
    const batch = "2026-12-14_132000_round";
    files.set("runs/queue.jsonl", JSON.stringify({ account: "layton", batch }) + "\n");
    for (const n of [1, 2, 3])
      files.set(`runs/layton/${batch}-a${n}/draft.txt`, `Production draft ${n}`);
    files.set(path, JSON.stringify({ system_prompt: "Original", prompt_history: [] }));
    const open = vi.fn();
    const queue = () => (
      <OpenPost.Provider value={writerOf(open)}>
        <XDraftQueue bot={{ ...BOT }} chatRef={BOT.chatRef!} />
      </OpenPost.Provider>
    );
    await using screen = await render(queue());
    await screen.getByRole("button", { name: "X writer", exact: true }).click();
    await page.getByRole("button", { name: /Post chats/ }).click();
    expect(screen.container.querySelectorAll("[data-x-draft]")).toHaveLength(0);
    await page.getByRole("button", { name: /Production draft 1/ }).click();
    expect(open).toHaveBeenCalledWith({ account: "layton", batch, index: 1 });
    await expect.element(page.getByRole("dialog", { name: "Post chats" })).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "X writer", exact: true }).click();
    await page.getByRole("button", { name: "Writer rules" }).click();
    await page.getByRole("button", { name: "Optimize Rules" }).click();
    expect(sentTexts()).toEqual(["Optimize Rules for layton"]);
    files.set(
      "accounts/layton/proposal.json",
      JSON.stringify({ id: "one", version: 0, old: "Original", proposed: "Updated" }),
    );
    await screen.rerender(queue());
    await expect.element(page.getByText("Proposed")).toBeVisible();
    expect(writes()).toHaveLength(0);
    await page.getByRole("button", { name: "Reject" }).click();
    const rejected = JSON.parse(writes()[0]!.contents!);
    expect(rejected).toEqual({ system_prompt: "Original", dismissed: "one", prompt_history: [] });
    files.set(path, JSON.stringify(rejected));
    files.set(
      "accounts/layton/proposal.json",
      JSON.stringify({ id: "two", version: 0, old: "Original", proposed: "Updated" }),
    );
    await screen.rerender(queue());
    await page.getByRole("button", { name: "Approve" }).click();
    const approved = JSON.parse(writes()[1]!.contents!);
    expect(approved.system_prompt).toBe("Updated");
    expect(approved.prompt_history[0].system_prompt).toBe("Original");
    files.set(path, JSON.stringify(approved));
    await screen.rerender(queue());
    await page.getByRole("button", { name: "Rollback" }).click();
    expect(JSON.parse(writes()[2]!.contents!).system_prompt).toBe("Original");
    await userEvent.type(
      page.getByRole("textbox", { name: "System prompt" }),
      "{Enter}2{Enter}3{Enter}4{Enter}5{Enter}6",
    );
    await expect.element(page.getByRole("button", { name: "Approve" })).toBeDisabled();
  });

  it("rates the exact writer output without starting a bot turn", async () => {
    using _mocks = freshMocks();
    files.set(`${DIR}/draft.txt`, DRAFT);
    files.set(`${DIR}/brief.txt`, "raw brief");
    await using screen = await showCard();
    await screen.getByRole("button", { name: "9", exact: true }).click();
    await userEvent.type(screen.getByRole("textbox", { name: "Gut reaction" }), "sounds right");
    await screen.getByRole("button", { name: "Save Rating" }).click();
    expect(writes()[0]?.relativePath).toBe(`${DIR}/rating_v1.json`);
    expect(JSON.parse(writes()[0]!.contents!)).toEqual({
      brief: "raw brief",
      draft: DRAFT,
      score: 9,
      note: "sounds right",
      timestamp: expect.any(String),
      rev: 1,
    });
    expect(sentTexts()).toEqual([]);
  });

  it("asks for a change and shows the new revision in the same card", async () => {
    using _mocks = freshMocks();
    files.set(`${DIR}/run.json`, '{"rev": 1, "fenced": 1}');
    files.set(`${DIR}/gate.json`, '{"pass": true, "errors": [], "warnings": []}');
    await using screen = await showCard();
    expect(screen.container.querySelector("[data-x-draft-gate]")).toBeNull();
    expect(screen.container.textContent).not.toContain("FACT GATE");

    await userEvent.type(
      screen.getByRole("textbox", { name: "Ask for a change" }),
      "cut the last line{Enter}",
    );
    // The text on the card goes first, so the bot revises exactly what was shown.
    expect(writes()).toEqual([
      expect.objectContaining({
        relativePath: `inbox/notes/${RUN_ID}.base.txt`,
        contents: `${DRAFT}\n`,
      }),
      expect.objectContaining({
        relativePath: `inbox/notes/${RUN_ID}.txt`,
        contents: "cut the last line\n",
      }),
    ]);
    expect(sentTexts()).toEqual([`Revise run ${RUN} from the card: cut the last line`]);
    await expect.element(screen.getByText("Rewriting…")).toBeVisible();
    await expect.element(screen.getByRole("textbox", { name: "Ask for a change" })).toHaveValue("");

    // The bot answers: revision 2 lands in the run's folder.
    files.set(`${DIR}/run.json`, '{"rev": 2, "fenced": 1}');
    files.set(`${DIR}/draft_v2.txt`, "the new hook\n\n> one line\n");
    files.set(
      `${DIR}/gate_v2.json`,
      '{"pass": false, "errors": ["15 minutes is not in the notes"], "warnings": []}',
    );
    await screen.rerender(cardView());
    const box = card(screen.container).querySelector("[data-x-draft-text]")!;
    expect(box.textContent).toBe("the new hook\n\n> one line");
    await expect.element(screen.getByText("revision 2 of 2")).toBeVisible();
    expect(screen.container.querySelector("[data-x-draft-status]")).toBeNull();

    // The arrows step back to the first draft, and Save Final names the revision shown.
    await screen.getByRole("button", { name: "Older revision" }).click();
    expect(box.textContent).toBe(DRAFT);
    await expect.element(screen.getByText("revision 1 of 2")).toBeVisible();
    await screen.getByRole("button", { name: "Save Final" }).click();
    expect(sentTexts().at(-1)).toBe(`Save final for run ${RUN} (revision 1)`);
  });

  it("says so when the rewrite fails instead of waiting", async () => {
    using _mocks = freshMocks();
    files.set(`${DIR}/run.json`, '{"rev": 1, "fenced": 1}');
    await using screen = await showCard();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Ask for a change" }),
      "shorter{Enter}",
    );
    await expect.element(screen.getByText("Rewriting…")).toBeVisible();
    files.set(`${DIR}/run.json`, '{"rev": 1, "fenced": 1, "errors": [{"rev": 2}]}');
    await screen.rerender(cardView());
    await expect.element(screen.getByText("Rewrite failed, see the bot's reply")).toBeVisible();
    await expect.element(screen.getByRole("textbox", { name: "Ask for a change" })).toBeEnabled();
  });

  it("marks the final saved only on the revision it was saved from", async () => {
    using _mocks = freshMocks();
    files.set(`${DIR}/run.json`, '{"rev": 2, "fenced": 1, "final_rev": 1}');
    files.set(`${DIR}/final.txt`, `${DRAFT}\n`);
    // Revision 2 has the same words as the saved final, but the final came from revision 1.
    files.set(`${DIR}/draft_v2.txt`, `${DRAFT}\n`);
    await using screen = await showCard();
    await expect.element(screen.getByText("revision 2 of 2")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Save Final" })).toBeEnabled();
    await screen.getByRole("button", { name: "Older revision" }).click();
    await expect.element(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
  });

  it("shows the card's own messages and the bot's update line as small chips", async () => {
    using mocks = freshMocks();
    files.set(`${DIR}/run.json`, '{"rev": 2, "fenced": 1}');
    files.set(`${DIR}/draft_v2.txt`, "the new hook\n");
    await using screen = await show(
      message("user", "u1", `Revise run ${RUN} from the card: cut the last line`),
      message("bot", "b1", `Updated ${RUN} to revision 2.`),
      message("user", "u2", `Save final for run ${RUN} (revision 2)`),
      message("user", "u3", "Revise run that thing please"),
    );
    const chips = [...screen.container.querySelectorAll("[data-x-draft-chip]")];
    expect(chips.map((chip) => chip.getAttribute("data-x-draft-chip"))).toEqual([
      "revise",
      "update",
      "final",
    ]);
    expect(chips.map((chip) => chip.textContent)).toEqual([
      "Change: cut the last line",
      "Draft updated to revision 2",
      "Save final · revision 2",
    ]);
    // An ordinary message stays a bubble.
    expect(screen.container.querySelectorAll('[data-bubble-block="user"]')).toHaveLength(1);
    // The update line re-reads the run, so the card above moves to the new revision.
    expect(mocks.refreshed()).toContainEqual(
      expect.objectContaining({
        input: expect.objectContaining({ relativePath: `${DIR}/run.json` }),
      }),
    );
  });

  it("looks right in light and dark", async () => {
    using _mocks = freshMocks();
    files.set(`${DIR}/run.json`, '{"rev": 2, "fenced": 1}');
    files.set(`${DIR}/gate.json`, '{"pass": true, "errors": [], "warnings": []}');
    files.set(`${DIR}/draft_v2.txt`, `${DRAFT.replace("every 15 minutes", "every hour")}\n`);
    files.set(
      `${DIR}/gate_v2.json`,
      '{"pass": true, "errors": [], "warnings": ["the hook runs long"]}',
    );
    await using screen = await showCard(1, [
      message("user", "u1", `Revise run ${RUN} from the card: check feeds every hour`),
      message("bot", "b1", `Updated ${RUN} to revision 2.`),
    ]);
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      for (const theme of ["light", "dark"]) {
        root.classList.toggle("dark", theme === "dark");
        await settleThemeForScreenshot();
        await page.screenshot({
          path: `../../../../../../.t3/screenshots/xdraft/card-${theme}.png`,
          element: screen.getByTestId("chat"),
        });
        await screen.getByRole("button", { name: "Edit" }).click();
        await page.screenshot({
          path: `../../../../../../.t3/screenshots/xdraft/card-editing-${theme}.png`,
          element: screen.getByTestId("chat"),
        });
        await screen.getByRole("button", { name: "Done" }).click();
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });
});

describe("xwriter.json", () => {
  const OTHER = JSON.stringify({
    accounts: [
      { key: "nova", name: "Nova Reyes", handle: "@nova_posts", finishing: true },
      { key: "orbit-2", name: "Orbit Daily", handle: "@orbit_daily" },
    ],
  });
  const other = () => parseXWriterConfig(OTHER)!;

  function queueRound(account: string, batch: string, title: string, count = 1) {
    files.set(`runs/${account}/${batch}-a1/draft.txt`, title);
    return JSON.stringify({ account, batch, count });
  }

  it("shows the configured handles in the queue, post chat, account picker and approve button", async () => {
    using _mocks = freshMocks();
    await page.viewport(1000, 720);
    files.set(XWRITER_FILE, OTHER);
    files.set(
      "runs/queue.jsonl",
      [
        queueRound("nova", "2026-12-18_090000_launch", "Nova launch post"),
        queueRound("orbit-2", "2026-12-18_100000_digest", "Orbit morning digest"),
        // An account the file does not list never shows.
        queueRound("layton", "2026-12-18_110000_hidden", "Hidden round"),
      ].join("\n"),
    );
    files.set(
      "accounts/orbit-2/prompt.json",
      JSON.stringify({ system_prompt: "Orbit rules", prompt_history: [] }),
    );
    files.set(
      "accounts/nova/prompt.json",
      JSON.stringify({ system_prompt: "Nova rules", prompt_history: [] }),
    );
    const open = vi.fn();
    await using screen = await render(
      <OpenPost.Provider value={writerOf(open, other())}>
        <XDraftQueue bot={BOT} chatRef={BOT.chatRef!} />
      </OpenPost.Provider>,
    );
    const trigger = screen.getByRole("button", { name: "X writer", exact: true });
    await trigger.click();
    // No account turns writing memory on, so the menu has no memory section.
    await expect.element(page.getByRole("button", { name: /Post chats/ })).toBeVisible();
    expect(page.getByRole("button", { name: /Writing memory/ }).elements()).toHaveLength(0);
    await page.getByRole("button", { name: /Post chats/ }).click();
    const queue = page.getByRole("dialog", { name: "Post chats" });
    await expect.element(queue.getByText("@nova_posts")).toBeVisible();
    await expect.element(queue.getByText("@orbit_daily")).toBeVisible();
    expect(queue.element().textContent).not.toContain("Hidden round");
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      for (const theme of ["light", "dark"]) {
        root.classList.toggle("dark", theme === "dark");
        await settleThemeForScreenshot();
        await page.screenshot({
          path: `../../../../../../.t3/screenshots/bot-cp90/queue-${theme}.png`,
        });
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
    await page.getByRole("button", { name: /Orbit morning digest/ }).click();
    expect(open).toHaveBeenCalledWith({
      account: "orbit-2",
      batch: "2026-12-18_100000_digest",
      count: 1,
      index: 1,
    });
    await trigger.click();
    await page.getByRole("button", { name: "Writer rules" }).click();
    const editor = page.getByRole("textbox", { name: "System prompt" });
    await expect.element(editor).toHaveValue("Orbit rules");
    await page.getByRole("button", { name: "@nova_posts" }).click();
    await expect.element(editor).toHaveValue("Nova rules");
    await expect
      .element(page.getByRole("button", { name: "@orbit_daily" }))
      .toHaveAttribute("aria-pressed", "false");
    await userEvent.keyboard("{Escape}");

    // A chat reply links to its post chat under the account's handle.
    const run = "nova/2026-12-18_090000_launch-a1";
    await screen.rerender(
      <OpenPost.Provider value={writerOf(open, other())}>
        {chat([
          message("bot", "nova", "```x-draft run=" + run + " rev=1 count=1\n" + DRAFT + "\n```"),
        ])}
      </OpenPost.Provider>,
    );
    await expect.element(screen.getByRole("button", { name: /Open post chat/ })).toBeVisible();
    expect(screen.container.textContent).toContain("@nova_posts");

    // The lesson's approve button names the post's account.
    const dir = "runs/" + run;
    files.set(dir + "/run.json", '{"rev":2}');
    files.set(dir + "/draft_v2.txt", "Edited");
    files.set(
      dir + "/lesson.json",
      JSON.stringify({
        id: "l",
        updated: "u",
        old: "Nova rules",
        proposed: "Better rules",
        tested: "Better rules",
        reason: "Why",
        rev: 2,
        final: null,
        version: 0,
        run,
        preview: { count: 1, before: ["A"], after: ["B"] },
      }),
    );
    const post = { account: "nova", batch: "2026-12-18_090000_launch", index: 1, count: 1 };
    await screen.rerender(<XPostThread bot={BOT} post={post} back={() => {}} />);
    await expect.element(screen.getByText("@nova_posts", { exact: true })).toBeVisible();
    await screen.getByRole("button", { name: "Preferences" }).click();
    await expect
      .element(screen.getByRole("button", { name: "Approve for @nova_posts" }))
      .toBeVisible();
  });

  it("names the configured account in a new round's notification", async () => {
    using _mocks = freshMocks();
    files.set(XWRITER_FILE, OTHER);
    const key = `x-writer:ping:${BOT.ref.environmentId}:${BOT.ref.projectId}`;
    localStorage.setItem(key, "nova/start");
    try {
      files.set(
        "runs/queue.jsonl",
        [
          JSON.stringify({ account: "nova", batch: "start" }),
          JSON.stringify({ account: "nova", batch: "one" }),
          JSON.stringify({ account: "orbit-2", batch: "two", count: 1 }),
          JSON.stringify({ account: "layton", batch: "three" }),
        ].join("\n"),
      );
      await using _screen = await render(<RoundNotifications bot={BOT} />);
      expect(
        toast.mock.calls.map(([input]) => (input as { description: string }).description),
      ).toEqual(["3 drafts for @nova_posts", "@orbit_daily · Open post chat"]);
    } finally {
      localStorage.removeItem(key);
    }
  });

  const transcript = () => [
    reply(),
    message("bot", "round", "```x-draft run=layton/round-a1 rev=1 count=1\nRound draft\n```"),
    message("user", "ask", `Revise run ${RUN} from the card: cut the last line`),
    message("bot", "update", `Updated ${RUN} to revision 2.`),
  ];

  async function writerChat() {
    const writer = makeBot({ handle: "layton-s-x-writer", name: "X Writer" });
    postHistory.chat = transcript();
    return render(
      <div className="flex h-screen">
        <BotChatSurface bot={writer} chatRef={writer.chatRef!} />
        <RoundNotifications bot={writer} />
        <XDraftQueue bot={BOT} chatRef={BOT.chatRef!} />
      </div>,
    );
  }

  it("refreshes a missing config when reopening the chat after xwriter.json is added", async () => {
    using mocks = freshMocks();
    files.delete(XWRITER_FILE);
    {
      await using first = await writerChat();
      expect(first.container.querySelector("[data-post-message]")).toBeNull();
    }
    const previous = mocks.refreshed().length;
    files.set(XWRITER_FILE, TWO_ACCOUNTS);
    await using reopened = await writerChat();
    expect(mocks.refreshed().slice(previous)).toContainEqual(
      expect.objectContaining({ input: expect.objectContaining({ relativePath: XWRITER_FILE }) }),
    );
    await expect.element(reopened.getByRole("button", { name: /Open post chat/ })).toBeVisible();
  });

  it("turns a configured writer's transcript into posts and chips", async () => {
    using _mocks = freshMocks();
    await using screen = await writerChat();
    await expect.element(screen.getByRole("button", { name: /Open post chat/ })).toBeVisible();
    expect(screen.container.querySelectorAll("[data-post-message]")).toHaveLength(1);
    expect(screen.container.querySelectorAll("[data-x-draft-chip]")).toHaveLength(2);
  });

  it.each([
    ["missing", null],
    ["not JSON", "{ accounts: "],
    ["without accounts", "{}"],
    ["with no accounts", '{"accounts": []}'],
    ["with a bad key", '{"accounts": [{"key": "../x", "name": "A", "handle": "@a"}]}'],
    ["with an upper-case key", '{"accounts": [{"key": "Nova", "name": "A", "handle": "@a"}]}'],
    ["without a handle", '{"accounts": [{"key": "a", "name": "A"}]}'],
    [
      "with a text flag",
      '{"accounts": [{"key": "a", "name": "A", "handle": "@a", "finishing": "yes"}]}',
    ],
    [
      "with a repeated key",
      '{"accounts": [{"key": "a", "name": "A", "handle": "@a"}, {"key": "a", "name": "B", "handle": "@b"}]}',
    ],
  ])("shows no X writer UI when xwriter.json is %s", async (_case, contents) => {
    using _mocks = freshMocks();
    if (contents === null) files.delete(XWRITER_FILE);
    else files.set(XWRITER_FILE, contents);
    const errors = vi.spyOn(console, "error");
    const key = `x-writer:ping:${BOT.ref.environmentId}:${BOT.ref.projectId}`;
    localStorage.removeItem(key);
    files.set("runs/queue.jsonl", JSON.stringify({ account: "layton", batch: "round" }) + "\n");
    files.set("accounts/layton/memory_reviews.json", JSON.stringify([{ id: "r", changes: [] }]));
    try {
      // Even the handle the writer used to be recognised by turns nothing on.
      await using screen = await writerChat();
      await expect.element(screen.getByRole("textbox")).toBeVisible();
      const drafts = screen.getByText("X draft", { exact: true });
      expect(drafts.elements()).toHaveLength(2);
      expect(drafts.nth(0).element().parentElement?.textContent).toContain(DRAFT.split("\n")[0]);
      expect(drafts.nth(1).element().parentElement?.textContent).toContain("Round draft");
      if (_case === "missing") await capturePost("history");
      await drafts.nth(0).click();
      const body = screen.container.querySelector("pre")!;
      expect(body.textContent).toBe(DRAFT);
      expect(getComputedStyle(body).whiteSpace).toBe("pre-wrap");
      expect(getComputedStyle(body).overflowWrap).toBe("break-word");
      if (_case === "missing") await capturePost("expanded");
      expect(screen.container.innerText).toContain(DRAFT);
      expect(screen.container.textContent).not.toContain("DRAFT for");
      expect(screen.container.textContent).not.toContain(RUN);
      expect(screen.container.textContent).not.toContain("```");
      await drafts.nth(0).click();
      expect(screen.container.innerText).not.toContain("every 15 minutes");
      expect(screen.container.textContent).not.toContain("Revise run");
      expect(screen.container.textContent).not.toContain("Updated " + RUN);
      expect(screen.container.querySelector("pre")).toBeNull();
      expect(screen.container.innerText).not.toContain("x-draft");
      await drafts.nth(1).click();
      expect(screen.container.querySelector("pre")?.textContent).toBe("Round draft");
      await drafts.nth(1).click();
      expect(screen.container.querySelector("pre")).toBeNull();
      for (const selector of ["[data-x-draft]", "[data-post-message]", "[data-x-draft-chip]"])
        expect(screen.container.querySelectorAll(selector)).toHaveLength(0);
      for (const name of [/Open post chat/, /Save Final/, /Save as Exemplar/])
        expect(screen.getByRole("button", { name }).elements()).toHaveLength(0);
      expect(screen.getByRole("button", { name: "X writer", exact: true }).elements()).toHaveLength(
        0,
      );
      expect(toast).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      expect(parseXWriterConfig(contents)).toBeNull();
    } finally {
      errors.mockRestore();
      localStorage.removeItem(key);
    }
  });

  it("reads finished.json and writing memory only for accounts that turn them on", async () => {
    using _mocks = freshMocks();
    const batch = "2026-12-18_120000_both";
    for (const account of ["layton", "grant"]) {
      files.set(`runs/${account}/${batch}-a1/draft.txt`, DRAFT);
      files.set(`runs/${account}/${batch}-a1/run.json`, '{"rev":1}');
      files.set(
        `runs/${account}/${batch}-a1/finished.json`,
        JSON.stringify({ rev: 1, saved: false, text: DRAFT }),
      );
    }
    files.set(
      "accounts/grant/writing_memory.json",
      JSON.stringify({ resolved: [], items: [{ id: "g", text: "Grant only", scope: "" }] }),
    );
    files.set(
      "accounts/layton/writing_memory.json",
      JSON.stringify({ resolved: [], items: [{ id: "l", text: "Layton only", scope: "" }] }),
    );
    const thread = (account: string) => (
      <XPostThread bot={BOT} post={{ account, batch, index: 1, count: 1 }} back={() => {}} />
    );
    await using screen = await render(thread("layton"));
    await expect
      .element(screen.getByRole("button", { name: "Finished · Review again" }))
      .toBeVisible();
    await screen.rerender(thread("grant"));
    await expect.element(screen.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
    expect(screen.container.textContent).not.toMatch(/Finish post|Finished/);

    await screen.rerender(<XDraftQueue bot={BOT} chatRef={BOT.chatRef!} />);
    await screen.getByRole("button", { name: "X writer", exact: true }).click();
    await page.getByRole("button", { name: /Writing memory/ }).click();
    await expect.element(page.getByText("Layton only")).toBeVisible();
    expect(page.getByText("Grant only").elements()).toHaveLength(0);
  });
});
