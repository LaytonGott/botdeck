import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { RegistryContext } from "@effect/atom-react";
import type { AssetCreateUrlResult } from "@t3tools/contracts";
import { PROJECT_FAVICON_FALLBACK_MARKER } from "@t3tools/shared/projectFavicon";
import { Atom, AsyncResult, AtomRegistry } from "effect/reactivity";
import { createContext, use } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { BOT_AVATAR_SHAPES, type BotAvatarColor } from "../botManifest";
import type { Bot } from "../botRoster";
import { BotChatPane } from "../chat/BotChatPane";
import { BotsShell } from "../screen/BotsShell";
import { BOTS_THEME } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import { BOT_AVATAR_PX, BotAvatar, type BotAvatarSize } from "./BotAvatar";
import { avatarFromHandle } from "./botAvatar.logic";

vi.mock("~/state/use-orchestration-command", () => ({ useOrchestrationCommand: () => vi.fn() }));
const FixtureBots = createContext<ReadonlyArray<Bot>>([]);
vi.mock("../useBots", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../useBots")>()),
  useBots: () => ({ bots: use(FixtureBots), isPending: false, hasFailedReads: false }),
}));

const PICTURE_ROOT = "/home/u/Bots/pic";
const workspace = vi.hoisted(() => ({
  src: undefined as unknown,
  request: undefined as unknown,
}));
vi.mock("~/state/assets", async (importOriginal) => {
  const original = await importOriginal<typeof import("~/state/assets")>();
  return {
    ...original,
    projectFaviconUrlAtom: (target: Parameters<typeof original.projectFaviconUrlAtom>[0]) =>
      target.cwd === PICTURE_ROOT
        ? (workspace.src as Atom.Writable<string | null>)
        : original.projectFaviconUrlAtom(target),
    assetEnvironment: {
      ...original.assetEnvironment,
      createUrl: (target: Parameters<typeof original.assetEnvironment.createUrl>[0]) =>
        target.input.resource._tag === "project-favicon" &&
        target.input.resource.cwd === PICTURE_ROOT
          ? (workspace.request as ReturnType<typeof original.assetEnvironment.createUrl>)
          : original.assetEnvironment.createUrl(target),
    },
  };
});
const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const SIZES = Object.keys(BOT_AVATAR_PX) as BotAvatarSize[];
const COLORS: ReadonlyArray<BotAvatarColor> = ["violet", "teal", "orange", "blue", "pink", "lime"];
const screenshots = "../../../../../.t3/screenshots/bot-y9v.3";

const shapeBots = BOT_AVATAR_SHAPES.map((shape, index) =>
  makeBot({
    handle: shape,
    name: `${shape[0]!.toUpperCase()}${shape.slice(1)} bot`,
    chat: index === 0 ? "none" : "idle",
    manifest: { avatar: { shape, color: COLORS[index % COLORS.length]! } },
  }),
);

function withProjectIcon(bot: Bot, projectIcon: Bot["project"]["projectIcon"]): Bot {
  return { ...bot, project: { ...bot.project, projectIcon } };
}

async function captureBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      expect(root.scrollWidth).toBe(root.clientWidth);
      await page.screenshot({ path: `${screenshots}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("BotAvatar", () => {
  it("draws the face derived from the handle when the manifest names none", async () => {
    const bot = makeBot({ handle: "scout", name: "Scout" });
    await using screen = await render(<BotAvatar bot={bot} />);
    const face = screen.getByRole("img", { name: "Scout", exact: true });
    const expected = avatarFromHandle("scout");
    await expect.element(face).toHaveAttribute("data-bot-avatar-shape", expected.shape);
    await expect.element(face).toHaveAttribute("data-bot-avatar-color", expected.color);
  });

  it("draws the manifest's avatar, even over a project icon", async () => {
    const bot = makeBot({
      handle: "scout",
      name: "Scout",
      manifest: { avatar: { shape: "hexagon", color: "teal" } },
    });
    await using screen = await render(
      <div>
        <BotAvatar bot={bot} />
        <BotAvatar bot={withProjectIcon(bot, { kind: "emoji", emoji: "🦊" })} />
      </div>,
    );
    const faces = screen.getByRole("img", { name: "Scout", exact: true });
    await expect.element(faces.nth(1)).toBeVisible();
    for (const face of faces.elements()) {
      expect(face).toHaveAttribute("data-bot-avatar-shape", "hexagon");
      expect(face).toHaveAttribute("data-bot-avatar-color", "teal");
    }
  });

  it("keeps a custom project icon when the manifest names no avatar", async () => {
    const bot = makeBot({ handle: "scout", name: "Scout" });
    await using screen = await render(
      <div>
        <BotAvatar bot={withProjectIcon(bot, { kind: "emoji", emoji: "🦊" })} size="lg" />
        <BotAvatar
          bot={withProjectIcon(bot, { kind: "monogram", text: "SC", color: "violet" })}
          size="lg"
        />
      </div>,
    );
    const icons = screen.getByRole("img", { name: "Scout", exact: true });
    await expect.element(icons.nth(1)).toBeVisible();
    expect(screen.container.querySelector("svg[data-bot-avatar-shape]")).toBeNull();
    for (const icon of icons.elements()) {
      expect(icon).toHaveAttribute("data-bot-avatar-project-icon");
    }
    await expect.element(icons.first()).toHaveTextContent("🦊");
    expect(icons.nth(1).element().querySelector("[data-slot=project-monogram]")).toBeTruthy();
    expect(icons.first().element().getBoundingClientRect().width).toBe(BOT_AVATAR_PX.lg);
  });

  it("edges the emoji tile at large sizes only", async () => {
    const bot = withProjectIcon(makeBot({ handle: "scout", name: "Scout" }), {
      kind: "emoji",
      emoji: "🦊",
    });
    await using screen = await render(
      <div className="flex items-center gap-4 bg-background p-4">
        {(["sm", "lg", "xl"] as const).map((size) => (
          <BotAvatar key={size} bot={bot} size={size} />
        ))}
      </div>,
    );
    const [small, large, extraLarge] = screen
      .getByRole("img", { name: "Scout", exact: true })
      .elements();
    await expect.element(page.elementLocator(extraLarge!)).toBeVisible();
    const ring = (element: Element) => getComputedStyle(element).boxShadow;
    for (const element of [large!, extraLarge!]) expect(ring(element)).toContain("1px inset");
    expect(ring(small!)).not.toContain("1px inset");
    await page.screenshot({
      path: "../../../../../.t3/screenshots/bot-eoui/emoji-tile-light.png",
      element: screen.container,
    });
  });

  it("holds a same-size skeleton while the workspace image loads, then shows it", async () => {
    const src = Atom.make<string | null>(null);
    const request = Atom.make<AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>>(
      AsyncResult.initial(true),
    );
    workspace.src = src;
    workspace.request = request;
    const registry = AtomRegistry.make();
    const base = makeBot({ handle: "pic", name: "Pic" });
    const bot = {
      ...base,
      project: { ...base.project, workspaceRoot: PICTURE_ROOT, faviconPath: "icon.png" },
    };
    await using screen = await render(
      <RegistryContext value={registry}>
        <BotAvatar bot={bot} size="lg" />
      </RegistryContext>,
    );
    const avatar = screen.getByRole("img", { name: "Pic", exact: true });
    const skeleton = avatar.element().querySelector("[data-slot=skeleton]");
    const expectBox = () => {
      const box = avatar.element().getBoundingClientRect();
      expect([box.width, box.height]).toStrictEqual([BOT_AVATAR_PX.lg, BOT_AVATAR_PX.lg]);
      expect(avatar.element()).toHaveClass("rounded-lg");
    };
    await expect.element(avatar).toBeVisible();
    expect(skeleton).toBeVisible();
    expect(skeleton?.getBoundingClientRect().width).toBe(BOT_AVATAR_PX.lg);
    expect(avatar.element().querySelector("[data-slot=project-monogram], img")).toBeNull();
    expectBox();

    await act(() =>
      registry.set(
        request,
        AsyncResult.success({ relativeUrl: "/api/assets/env-1/icon.png", expiresAt: 0 }),
      ),
    );
    expect(avatar.element().querySelector("[data-slot=skeleton]")).toBeVisible();
    expect(avatar.element().querySelector("[data-slot=project-monogram]")).toBeNull();

    await act(() => registry.set(src, PIXEL));
    await vi.waitFor(() =>
      expect(avatar.element().querySelector("[data-slot=skeleton]")).toBeNull(),
    );
    const image = avatar.element().querySelector("img");
    expect(image).toHaveAttribute("src", PIXEL);
    expect(image).toBeVisible();
    expect(image?.getBoundingClientRect().width).toBe(BOT_AVATAR_PX.lg);
    expect(avatar.element().querySelector("[data-slot=project-monogram]")).toBeNull();
    expectBox();
  });

  it("falls back to the project monogram when the workspace image is missing", async () => {
    workspace.src = Atom.make<string | null>(null);
    workspace.request = Atom.make<AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>>(
      AsyncResult.success({
        relativeUrl: `/api/assets/env-1/${PROJECT_FAVICON_FALLBACK_MARKER}`,
        expiresAt: 0,
      }),
    );
    const base = makeBot({ handle: "pic", name: "Pic" });
    const bot = {
      ...base,
      project: { ...base.project, workspaceRoot: PICTURE_ROOT, faviconPath: "icon.png" },
    };
    await using screen = await render(
      <RegistryContext value={AtomRegistry.make()}>
        <BotAvatar bot={bot} size="lg" />
      </RegistryContext>,
    );
    const avatar = screen.getByRole("img", { name: "Pic", exact: true });
    await expect.element(avatar).toBeVisible();
    expect(avatar.element().querySelector("[data-slot=project-monogram]")).toBeTruthy();
    expect(avatar.element().querySelector("[data-slot=skeleton]")).toBeNull();
  });

  it("sizes the face per size and marks it working", async () => {
    const bot = makeBot({ handle: "scout", name: "Scout" });
    await using screen = await render(
      <div className="flex items-start gap-2">
        {SIZES.map((size) => (
          <span key={size} data-testid={size}>
            <BotAvatar bot={bot} size={size} working={size === "xl"} />
          </span>
        ))}
      </div>,
    );
    for (const size of SIZES) {
      const face = screen.getByTestId(size).getByRole("img", { name: "Scout", exact: true });
      await expect.element(face).toBeVisible();
      const box = face.element().getBoundingClientRect();
      expect([box.width, box.height]).toStrictEqual([BOT_AVATAR_PX[size], BOT_AVATAR_PX[size]]);
      const wrapper = face.element().parentElement!.getBoundingClientRect();
      expect([wrapper.width, wrapper.height]).toStrictEqual([
        BOT_AVATAR_PX[size],
        BOT_AVATAR_PX[size],
      ]);
      if (size === "xl") {
        await expect.element(face).toHaveAttribute("data-bot-avatar-working", "true");
      } else {
        await expect.element(face).not.toHaveAttribute("data-bot-avatar-working");
      }
    }
  });

  it("captures every shape at every size on the roster and panel surfaces", async () => {
    await page.viewport(1280, 1000);
    const plain = makeBot({ handle: "fox", name: "Fox" });
    const fallbacks = [
      withProjectIcon(plain, { kind: "emoji", emoji: "🦊" }),
      withProjectIcon(plain, { kind: "monogram", text: "FX", color: "violet" }),
      withProjectIcon(plain, { kind: "lucide", name: "folder-code", color: "blue" }),
    ];
    const sheet = (
      <div className="flex flex-wrap gap-3 bg-background p-4 text-foreground">
        {[BOTS_THEME.rosterColumn, BOTS_THEME.detailsColumn].map((surface) => (
          <div key={surface} className={surface}>
            <div className="flex flex-col gap-3 p-4">
              {[...shapeBots, ...fallbacks].map((bot) => (
                <div
                  key={`${bot.manifest.handle}/${bot.project.projectIcon?.kind}`}
                  className="flex items-center gap-3"
                >
                  {SIZES.map((size) => (
                    <BotAvatar key={size} bot={bot} size={size} working={size === "xs"} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
    await using screen = await render(sheet);
    await expect.element(screen.getByRole("img", { name: "Triangle bot" }).first()).toBeVisible();
    await captureBothThemes("sheet-1280");
  });

  it.each([1280, 390])("captures the shell's avatars at %i px", async (width) => {
    await page.viewport(width, width === 390 ? 844 : 760);
    const bot = shapeBots[0]!;
    const root = createRootRoute();
    const chat = createRoute({ getParentRoute: () => root, id: "_chat" });
    const bots = createRoute({ getParentRoute: () => chat, path: "bots", component: BotsShell });
    const selected = createRoute({
      getParentRoute: () => bots,
      path: "$environmentId/$projectId",
      component: BotChatPane,
    });
    const router = createRouter({
      routeTree: root.addChildren([chat.addChildren([bots.addChildren([selected])])]),
      history: createMemoryHistory({
        initialEntries: [`/bots/${bot.ref.environmentId}/${bot.ref.projectId}`],
      }),
      disableGlobalCatchBoundary: true,
    });
    await router.load();
    await using screen = await render(
      <FixtureBots value={shapeBots}>
        <RouterProvider router={router} />
      </FixtureBots>,
      { router: false },
    );
    const pane = screen.getByRole("region", { name: "Chat" });
    await expect.element(pane.getByText("No chat yet")).toBeVisible();
    await captureBothThemes(`shell-${width}`);
  });
});
