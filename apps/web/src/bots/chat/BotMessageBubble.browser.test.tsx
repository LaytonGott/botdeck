import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import ChatMarkdown from "~/components/ChatMarkdown";
import { cn } from "~/lib/utils";
import type { ChatAttachment } from "~/types";
import { render, stubGlobal } from "../../../test/render";
import { BotAvatarFace } from "../avatar/BotAvatarFace";
import { BOT_PALETTE_CLASSES, LIGHT_BUBBLE_INK } from "../avatar/botPaletteClasses";
import { BOT_AVATAR_COLORS } from "../botManifest";
import type { Bot } from "../botRoster";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { settleThemeForScreenshot } from "../screen/settleThemeForScreenshot";
import { makeBot } from "../testing/fixtures";
import { BotMessageBubble } from "./BotMessageBubble";
import type { BotChatMessageItem } from "./botChatItems";

const { openFile } = vi.hoisted(() => ({ openFile: vi.fn() }));
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: () =>
    ({
      serverConfig: {
        availableEditors: ["file-manager"],
        keybindingsConfigPath: "/host/state/keybindings.json",
      },
    }) as never,
}));
vi.mock(import("~/remoteOpen"), async (original) => ({
  ...(await original()),
  useRemoteOpenResolution: () => ({ isResolved: true, state: { mode: "local-exec" } }) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: (_id, scope) => scope === "orchestration:operate",
}));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: () => openFile }));

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.4";
const BOT = makeBot({ handle: "scout", name: "Scout" });
const CHAT_REF = BOT.chatRef!;
const AT = "2026-12-04T08:48:00.000Z";
// A 1x1 PNG, so thumbnails load without a server.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const RUST_WIKI = "https://en.wikipedia.org/wiki/Rust_(programming_language)";

const WIDE_TABLE = [
  "| Stop | Arrive | Leave | Distance | Climb | Notes |",
  "| --- | --- | --- | ---: | ---: | --- |",
  "| Trailhead lot | 7:00 | 7:15 | 0 km | 0 m | Fill water bottles |",
  "| Larch saddle | 8:40 | 8:55 | 5.2 km | 410 m | Steepest stretch |",
  "| Ridge lookout | 10:30 | 11:15 | 9.8 km | 620 m | Lunch in the shade |",
  "| Creek ford | 12:50 | 13:00 | 14.1 km | 120 m | Ankle deep |",
  "| Trailhead lot | 14:30 | | 18.6 km | 40 m | Home with time to spare |",
].join("\n");

function message(
  overrides: Partial<BotChatMessageItem> & Pick<BotChatMessageItem, "id" | "text">,
): BotChatMessageItem {
  return {
    kind: "message",
    role: "bot",
    source: "bot",
    at: AT,
    streaming: false,
    attachments: [],
    ...overrides,
  };
}

const PLAN_PDF: ChatAttachment = {
  type: "file",
  id: "file-plan",
  name: "ridge-loop-saturday.pdf",
  mimeType: "application/pdf",
  sizeBytes: 48_128,
};
const IMAGE: ChatAttachment = {
  type: "image",
  id: "image-map",
  name: "trail-map.png",
  mimeType: "image/png",
  sizeBytes: 75,
  previewUrl: PNG,
};

const EXCHANGE: ReadonlyArray<BotChatMessageItem> = [
  message({
    id: "m1",
    text: "Good news: the rain cleared overnight, so Saturday looks dry for the **ridge loop**. Should I plan the day around it?",
  }),
  message({
    id: "m2",
    role: "user",
    source: "you",
    text: "Yes please. We can leave at 7, and Sam has to be home by 3.",
  }),
  message({
    id: "m3",
    text: `This plan keeps you inside that window:\n\n${WIDE_TABLE}\n\nThe big climb comes first, while the air is still **cool**.`,
  }),
  message({
    id: "m4",
    text: "I saved the timings as a printable sheet. The latest route is at https://trails.example/ridge.",
    attachments: [PLAN_PDF],
  }),
];

async function renderMessages(
  items: ReadonlyArray<BotChatMessageItem>,
  { width = 1280, height = 800, bot = BOT }: { width?: number; height?: number; bot?: Bot } = {},
) {
  await page.viewport(width, height);
  return render(
    <div data-testid="chat-page" className={cn(BOTS_THEME.chatSurface, "h-auto text-foreground")}>
      <ol
        aria-label="Chat"
        className={cn(BOTS_THEME.chatColumn, "flex flex-col gap-3 py-4")}
        data-testid="chat-column"
      >
        {items.map((item) => (
          <li key={item.id} className="flex min-w-0">
            <BotMessageBubble
              item={item}
              bot={bot}
              chatRef={CHAT_REF}
              cwd={bot.project.workspaceRoot}
            />
          </li>
        ))}
      </ol>
    </div>,
  );
}

function bubble(container: Element, role: BotChatMessageItem["role"]): HTMLElement {
  const group = container.querySelector(`[data-bot-message="${role}"]`)!;
  return group.querySelector<HTMLElement>("[data-bubble-block]")!;
}

async function screenshotBothThemes(element: Element, name: string, dir = SCREENSHOTS) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await page.screenshot({ path: `${dir}/${name}-${theme}.png`, element });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

/** Paints `colors` over each other on a 1x1 canvas and returns the resulting sRGB pixel. */
function paint(...colors: ReadonlyArray<string>): [number, number, number] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const color of colors) {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  }
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

function luminance(rgb: ReadonlyArray<number>): number {
  const [red = 0, green = 0, blue = 0] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio of the bubble's surface against the page behind it. */
function surfaceContrast(page: Element, surface: Element): number {
  const pageColor = getComputedStyle(page).backgroundColor;
  const back = luminance(paint(pageColor));
  const front = luminance(paint(pageColor, getComputedStyle(surface).backgroundColor));
  return (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05);
}

/** WCAG contrast ratio of the bubble's text against its surface over the page. */
/** WCAG contrast ratio of the rendered `text` against `surface`'s fill over the page. */
function textContrast(page: Element, surface: Element, text: Element): number {
  const pageColor = getComputedStyle(page).backgroundColor;
  const fillColor = getComputedStyle(surface).backgroundColor;
  const fill = luminance(paint(pageColor, fillColor));
  const ink = luminance(paint(pageColor, fillColor, getComputedStyle(text).color));
  return (Math.max(ink, fill) + 0.05) / (Math.min(ink, fill) + 0.05);
}

describe("BotMessageBubble", () => {
  it("shows each palette color on your message and link in both themes", async () => {
    await page.viewport(1277, 736);
    const sample = message({
      id: "sample",
      role: "user",
      source: "you",
      text: "See https://t3.codes",
    });
    await using screen = await render(
      <section className={cn(BOTS_THEME.chatSurface, "h-dvh gap-4 p-6 text-foreground")}>
        <h1 className="text-xl font-semibold">Your messages</h1>
        <div className="grid flex-1 grid-cols-4 gap-x-8">
          {BOT_AVATAR_COLORS.map((color) => {
            const bot = makeBot({
              handle: color,
              manifest: { avatar: { shape: "circle", color } },
            });
            return (
              <figure key={color} data-testid={color} className="min-w-0">
                <figcaption className="mb-1.5 flex justify-end gap-2 text-sm">
                  <span className="font-medium capitalize">{color}</span>
                  <span data-ratio="" className="text-muted-foreground tabular-nums" />
                </figcaption>
                <BotMessageBubble
                  item={sample}
                  bot={bot}
                  chatRef={CHAT_REF}
                  cwd={bot.project.workspaceRoot}
                />
              </figure>
            );
          })}
        </div>
      </section>,
    );

    const sheet = screen.container.querySelector("section")!;
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      for (const theme of ["light", "dark"]) {
        root.classList.toggle("dark", theme === "dark");
        await settleThemeForScreenshot();
        for (const color of BOT_AVATAR_COLORS) {
          const figure = screen.getByTestId(color).element();
          const body = bubble(figure, "user");
          const face = BOT_PALETTE_CLASSES[color];
          // Clear's frosted bubble is see-through with its own ink; its own test covers it.
          if (!face.glass) {
            const fill = (face.bubbleClassName ?? face.swatchClassName).split(" ")[0]!.slice(4, -1);
            expect(getComputedStyle(body).backgroundColor, color).toBe(
              `rgb(${paint(fill).join(", ")})`,
            );
            // Bright faces (gold, yellow, lime) keep their color with near-black text; the rest get white.
            const bright = face.bubbleClassName?.includes(LIGHT_BUBBLE_INK) ?? false;
            for (const ink of [body, figure.querySelector("a")!]) {
              const [red, green, blue] = paint(getComputedStyle(ink).color);
              if (bright) expect(Math.max(red, green, blue), color).toBeLessThanOrEqual(20);
              else expect([red, green, blue], color).toEqual([255, 255, 255]);
            }
          }
          const ratio = textContrast(sheet, body, body);
          expect(ratio, color).toBeGreaterThanOrEqual(4.5);
          figure.querySelector("[data-ratio]")!.textContent = `${ratio.toFixed(2)}:1`;
        }
        await page.screenshot({
          path: `../../../../../.t3/screenshots/bot-xw98.27/bubble-white-text-${theme}.png`,
          element: sheet,
        });
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });

  it("renders a bot message as Markdown on the left", async () => {
    await using screen = await renderMessages([
      message({
        id: "m1",
        text: "Here is **the plan**:\n\n- read the inbox\n- draft replies\n\nSee [the docs](https://t3.codes/docs).",
      }),
    ]);
    await expect.element(screen.getByText("the plan")).toBeVisible();
    expect(screen.container.querySelector("strong")?.textContent).toBe("the plan");
    await expect.element(screen.getByText("draft replies")).toBeVisible();
    expect(screen.getByText("draft replies").element().closest("ul")).not.toBeNull();
    await expect.element(screen.getByRole("link", { name: "the docs" })).toBeVisible();

    const column = screen.container.querySelector("[data-testid=chat-column] > li")!;
    const body = bubble(screen.container, "bot");
    expect(body.className).toContain(BOTS_THEME.bubbleBot);
    const columnBox = column.getBoundingClientRect();
    const box = body.getBoundingClientRect();
    expect(Math.abs(box.left - columnBox.left)).toBeLessThan(1);
    expect(box.right).toBeLessThan(columnBox.right - 40);
  });

  it.each([1280, 390])(
    "lifts the bot bubble off the chat surface in both themes at %i px",
    async (width) => {
      await using screen = await renderMessages(
        [message({ id: "m1", text: "Saturday looks dry." })],
        { width },
      );
      const sentence = screen.getByText("Saturday looks dry.");
      await expect.element(sentence).toBeVisible();
      const chatPage = screen.getByTestId("chat-page").element();
      const body = bubble(screen.container, "bot");
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      const read = async (theme: "light" | "dark") => {
        root.classList.toggle("dark", theme === "dark");
        await Promise.all(document.getAnimations().map((animation) => animation.finished));
        return {
          fill: getComputedStyle(body).backgroundColor,
          lift: surfaceContrast(chatPage, body),
          text: textContrast(chatPage, body, sentence.element()),
        };
      };
      try {
        const light = await read("light");
        expect(light.lift).toBeGreaterThanOrEqual(1.15);
        expect(light.text).toBeGreaterThanOrEqual(7);

        const dark = await read("dark");
        expect(dark.lift).toBeGreaterThanOrEqual(1.2);
        expect(dark.text).toBeGreaterThanOrEqual(7);
        expect(dark.fill).not.toBe(light.fill);
      } finally {
        root.classList.toggle("dark", wasDark);
      }
      await screenshotBothThemes(
        chatPage,
        `bubble-${width}`,
        "../../../../../.t3/screenshots/bot-eoui",
      );
    },
  );

  it("renders your message on the right in the bot's accent, as plain text", async () => {
    await using screen = await renderMessages([
      message({
        id: "m2",
        role: "user",
        source: "you",
        text: `**not bold**\nsecond line (${RUST_WIKI}).`,
      }),
    ]);
    await expect.element(screen.getByText(/\*\*not bold\*\*/)).toBeVisible();
    const link = screen.getByRole("link", { name: RUST_WIKI });
    await expect.element(link).toBeVisible();
    expect(link.element()).toHaveAttribute("href", RUST_WIKI);
    expect(screen.container.querySelector("strong")).toBeNull();

    const body = bubble(screen.container, "user");
    expect(body).toHaveClass(...botAccent(BOT.manifest).bubble.split(" "));
    expect(body.textContent).toContain("\n");
    const columnBox = screen.container.querySelector("[data-testid=chat-column] > li")!;
    const box = body.getBoundingClientRect();
    expect(Math.abs(box.right - columnBox.getBoundingClientRect().right)).toBeLessThan(1);
    await expect.element(screen.getByText("From a routine")).not.toBeInTheDocument();
  });

  it.each([
    // The white bot's zinc bubble stands off the light chat on its own: no outline.
    ["white", "#71717a", "no"],
    ["black", "#18181b", "dark"],
  ] as const)(
    "fills the %s bot's bubble with %s and edges it in %s mode",
    async (color, hex, edgedTheme) => {
      const bot = makeBot({ handle: color, manifest: { avatar: { shape: "circle", color } } });
      await using screen = await renderMessages(
        [message({ id: "u1", role: "user", source: "you", text: "Pack the rain shells too." })],
        { bot, width: 390, height: 240 },
      );
      const body = bubble(screen.container, "user");
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      try {
        for (const theme of ["light", "dark"] as const) {
          root.classList.toggle("dark", theme === "dark");
          expect(paint(getComputedStyle(body).backgroundColor), theme).toEqual(paint(hex));
          expect(getComputedStyle(body).boxShadow.includes(" 1px inset"), theme).toBe(
            theme === edgedTheme,
          );
        }
      } finally {
        root.classList.toggle("dark", wasDark);
      }
      await screenshotBothThemes(
        screen.container.querySelector("[data-testid=chat-page]")!,
        `bubble-${color}`,
        "../../../../../.t3/screenshots/bot-w036",
      );
    },
  );

  it("frosts the Clear bot's bubbles with text at 4.5:1 in both themes", async () => {
    // Reduced motion, so the header face is never caught mid-blink in the screenshot.
    const matchMedia = window.matchMedia.bind(window);
    using _still = stubGlobal("matchMedia", (query: string) =>
      query === "(prefers-reduced-motion: reduce)"
        ? Object.assign(new EventTarget(), { matches: true })
        : matchMedia(query),
    );
    const bot = makeBot({
      handle: "glass",
      name: "Glass",
      manifest: { avatar: { shape: "bubble", color: "clear" } },
    });
    await page.viewport(1277, 736);
    const items = [
      message({
        id: "u1",
        role: "user",
        source: "you",
        text: "Can you check the forecast for the ridge loop on Saturday?",
      }),
      message({
        id: "b1",
        text: "Saturday looks dry: clear skies from 7 AM, a light breeze on the ridge after noon.",
      }),
      message({
        id: "u2",
        role: "user",
        source: "you",
        text: "Great, plan it around a 7 AM start. Route notes at https://trails.example/ridge",
      }),
    ];
    await using screen = await render(
      <div data-testid="chat-page" className={cn(BOTS_THEME.chatSurface, "h-dvh text-foreground")}>
        <header className="flex items-center gap-3 border-b border-border/60 px-6 py-3">
          <BotAvatarFace shape="bubble" color="clear" size={32} seed="glass" />
          <span className="font-semibold">Glass</span>
        </header>
        <ol aria-label="Chat" className={cn(BOTS_THEME.chatColumn, "flex flex-col gap-3 py-6")}>
          {items.map((item) => (
            <li key={item.id} className="flex min-w-0">
              <BotMessageBubble
                item={item}
                bot={bot}
                chatRef={CHAT_REF}
                cwd={bot.project.workspaceRoot}
              />
            </li>
          ))}
        </ol>
      </div>,
    );
    await expect.element(screen.getByText(/forecast for the ridge loop/)).toBeVisible();
    const chatPage = screen.getByTestId("chat-page").element();
    const bodies = [...chatPage.querySelectorAll<HTMLElement>('[data-bubble-block="user"]')];
    expect(bodies).toHaveLength(2);
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      for (const theme of ["light", "dark"] as const) {
        root.classList.toggle("dark", theme === "dark");
        await settleThemeForScreenshot();
        for (const svg of chatPage.querySelectorAll("svg")) svg.pauseAnimations();
        for (const body of bodies) {
          const style = getComputedStyle(body);
          // Frosted: a see-through fill with a sheen, an edge and a top highlight, not a flat gray.
          expect(style.backgroundImage, theme).toContain("linear-gradient");
          expect(style.boxShadow, theme).toContain("inset");
          expect(textContrast(chatPage, body, body), theme).toBeGreaterThanOrEqual(4.5);
          // The sheen's top stop over the fill: still 4.5:1 where it is strongest.
          const sheen = /rgba?\([^)]*\)|oklab\([^)]*\)|oklch\([^)]*\)/.exec(
            style.backgroundImage,
          )![0];
          const surface = getComputedStyle(chatPage).backgroundColor;
          const top = luminance(paint(surface, style.backgroundColor, sheen));
          const ink = luminance(paint(surface, style.backgroundColor, sheen, style.color));
          expect(
            (Math.max(top, ink) + 0.05) / (Math.min(top, ink) + 0.05),
            `${theme} under the sheen`,
          ).toBeGreaterThanOrEqual(4.5);
          const link = body.querySelector("a");
          if (link) expect(getComputedStyle(link).color, theme).toBe(style.color);
        }
        await page.screenshot({
          element: chatPage,
          path: `../../../../../.t3/screenshots/bot-3fk8/clear-chat-${theme}.png`,
        });
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });

  it("marks messages a routine or another chat sent", async () => {
    await using screen = await renderMessages([
      message({ id: "r1", role: "user", source: "routine", text: "Check the trail report." }),
      message({ id: "o1", role: "user", source: "other", text: "Quill shared the packing list." }),
    ]);
    await expect.element(screen.getByText("From a routine")).toBeVisible();
    await expect.element(screen.getByText("From another chat")).toBeVisible();
  });

  it("puts a wide table in its own bubble that scrolls inside itself on a phone", async () => {
    await using screen = await renderMessages([EXCHANGE[2]!], { width: 390, height: 844 });
    await expect.element(screen.getByRole("table")).toBeVisible();

    const blocks = [...screen.container.querySelectorAll<HTMLElement>("[data-bubble-block]")];
    expect(blocks.map((block) => block.dataset.bubbleBlock)).toEqual(["text", "table", "text"]);
    const table = blocks[1]!;
    expect(table.querySelector("table")).not.toBeNull();
    expect(blocks[0]!.querySelector("table")).toBeNull();
    const scrollers = [table, ...table.querySelectorAll("*")].filter(
      (element) => element.scrollWidth > element.clientWidth + 1,
    );
    expect(scrollers.length).toBeGreaterThan(0);
    expect(table.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it("keeps short table cells on one line in a narrow chat and still wraps long ones", async () => {
    const long = "Shade most of the way, with a creek to cool off at the turnaround";
    const table = [
      "| Trail | Drive time | Dogs | Rating |",
      "| --- | ---: | --- | --- |",
      "| Fernback | 1 h 10 | Yes | 4.8 (412) |",
      "| Quarry Ridge | 1 h 35 | Leash | 4.4 (1,980) |",
      `| Mill Creek | 55 min | Yes | ${long} |`,
    ].join("\n");
    // The chat lane at 1024 px with the roster and details columns open.
    await using screen = await renderMessages([message({ id: "t1", text: table })], {
      width: 410,
    });
    await expect.element(screen.getByRole("table")).toBeVisible();
    const lines = (cell: Element) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    };
    for (const cell of screen.container.querySelectorAll("th, td")) {
      const text = cell.textContent!.trim();
      if (text === long) expect(lines(cell), text).toBeGreaterThan(1);
      else expect(lines(cell), text).toBe(1);
    }
    const lane = screen.getByTestId("chat-column").element().getBoundingClientRect();
    const wrapper = screen.container.querySelector("[data-bubble-block=table]")!;
    expect(wrapper.getBoundingClientRect().right).toBeLessThanOrEqual(lane.right);
  });

  it("puts a code fence in its own bubble", async () => {
    await using screen = await renderMessages([
      message({ id: "c1", text: "Run this:\n\n```sh\nvp i\n```\n\nThen reload." }),
    ]);
    await expect.element(screen.getByText("Then reload.")).toBeVisible();
    const blocks = [...screen.container.querySelectorAll<HTMLElement>("[data-bubble-block]")];
    expect(blocks.map((block) => block.dataset.bubbleBlock)).toEqual(["text", "code", "text"]);
    expect(blocks[1]!.textContent).toContain("vp i");
    expect(blocks[0]!.textContent).not.toContain("vp i");
  });

  it.each([
    [
      "four-space indented lines",
      "    const a = 1;\n    const b = 2;",
      "const a = 1;\nconst b = 2;",
    ],
    [
      "a fence indented two spaces",
      "  ```python\n  print('hi')\n    nested()\n  ```",
      "print('hi')\n  nested()",
    ],
  ])("renders %s as code, as ChatMarkdown does unsplit", async (_name, text, code) => {
    await using screen = await renderMessages([message({ id: "i1", text })]);
    await using reference = await render(
      <div data-testid="reference">
        <ChatMarkdown
          text={text}
          cwd={BOT.project.workspaceRoot}
          environmentId={CHAT_REF.environmentId}
          threadRef={CHAT_REF}
          isStreaming={false}
          streamingId="reference"
        />
      </div>,
    );
    const bubbleCode = screen.getByRole("code");
    const referenceCode = reference.getByRole("code");
    await expect.element(bubbleCode).toBeVisible();
    await expect.element(referenceCode).toBeVisible();
    expect(bubbleCode.element().textContent).toBe(referenceCode.element().textContent);
    expect(bubbleCode.element().textContent).toContain(code);
  });

  it("shows an image as a thumbnail and a file card that opens the stored file in its default app", async () => {
    await using screen = await renderMessages([
      message({ id: "a1", text: "Map and plan attached.", attachments: [IMAGE, PLAN_PDF] }),
    ]);
    const thumbnail = screen.getByRole("img", { name: "trail-map.png" });
    await expect.element(thumbnail).toBeVisible();
    expect(thumbnail.element().getAttribute("src")).toBe(PNG);
    expect(screen.getByRole("link", { name: "Open trail-map.png" }).element()).toHaveAttribute(
      "href",
      PNG,
    );

    const card = screen.container.querySelector("[data-bot-file-card]")!;
    await expect.element(screen.getByText("ridge-loop-saturday.pdf")).toBeVisible();
    expect(card.textContent).toMatch(/PDF · 47(\.0)? KB/);

    await screen.getByRole("button", { name: "Open ridge-loop-saturday.pdf" }).click();
    expect(openFile).toHaveBeenCalledExactlyOnceWith({
      environmentId: CHAT_REF.environmentId,
      input: { cwd: "/host/state/attachments/file-plan.pdf", editor: "file-manager" },
    });
    expect(screen.router!.state.location.pathname).toBe("/");
  });

  it("resolves a reference link whose definition sits past a code bubble", async () => {
    const text = "See [the guide][docs].\n\n```sh\nvp i\n```\n\n[docs]: https://example.org/guide";
    await using screen = await renderMessages([message({ id: "d1", text })]);
    await using reference = await render(
      <ChatMarkdown
        text={text}
        cwd={BOT.project.workspaceRoot}
        environmentId={CHAT_REF.environmentId}
        threadRef={CHAT_REF}
        isStreaming={false}
        streamingId="reference"
      />,
    );
    const expected = reference.getByRole("link", { name: "the guide" });
    await expect.element(expected).toBeVisible();
    const link = screen.getByRole("link", { name: "the guide" });
    await expect.element(link).toBeVisible();
    expect(link.element().getAttribute("href")).toBe(expected.element().getAttribute("href"));
    expect(link.element().getAttribute("href")).toBe("https://example.org/guide");
    const blocks = [...screen.container.querySelectorAll<HTMLElement>("[data-bubble-block]")];
    // The block holding only the definition renders nothing, so it gets no empty bubble.
    expect(blocks.map((block) => block.dataset.bubbleBlock)).toEqual(["text", "code"]);
    expect(screen.container.textContent).not.toContain("[docs]");
  });

  it("shows the copy button and time on hover and copies the message text", async () => {
    await using screen = await renderMessages([EXCHANGE[0]!]);
    using writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const meta = screen.container.querySelector<HTMLElement>("[data-bot-bubble-meta]")!;
    expect(getComputedStyle(meta).opacity).toBe("0");

    await userEvent.hover(screen.getByText("ridge loop"));
    await vi.waitFor(() => expect(getComputedStyle(meta).opacity).toBe("1"));
    expect(meta.querySelector("time")?.getAttribute("datetime")).toBe(AT);
    await screen.getByRole("button", { name: "Copy message" }).click();
    expect(writeText).toHaveBeenCalledWith(EXCHANGE[0]!.text);
  });

  it("captures a short exchange for the design check", async () => {
    for (const width of [1280, 390]) {
      await using screen = await renderMessages(EXCHANGE, { width, height: 1200 });
      await expect.element(screen.getByText("ridge-loop-saturday.pdf")).toBeVisible();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      await screenshotBothThemes(
        screen.container.querySelector("[data-testid=chat-page]")!,
        `exchange-${width}`,
      );
    }
  });
});
