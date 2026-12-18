import { EnvironmentId, MessageId, ThreadId, type AssistantCitation } from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { assistantCitationNavigation } from "../../lib/assistantCitationNavigation";
import {
  isSidebarUtilityPage,
  startMainAppLocationTracking,
  useCloseAppModal,
  useNavigateToMainApp,
} from "./mainAppLocation";

const THREAD_PATH = "/environment-one/thread-one";
const BOT_PATH = "/bots/environment-one/project-one";

const citation: AssistantCitation = {
  version: 1,
  environmentId: EnvironmentId.make("environment-one"),
  threadId: ThreadId.make("thread-one"),
  messageId: MessageId.make("assistant-one"),
  text: "quoted reply",
  start: 0,
  end: 12,
  prefix: "",
  suffix: "",
};

function ReturnControls() {
  const closeAppModal = useCloseAppModal();
  const navigateToMainApp = useNavigateToMainApp();
  return (
    <>
      <button type="button" onClick={() => void closeAppModal()}>
        Close modal
      </button>
      <button type="button" onClick={() => void navigateToMainApp()}>
        Back to app
      </button>
    </>
  );
}

// The tracker records on onResolved, which the router emits only once React commits the page.
async function settled(router: AnyRouter, navigation: Promise<void>) {
  await navigation;
  await vi.waitFor(() =>
    expect(router.state.resolvedLocation?.href).toBe(router.state.location.href),
  );
}

describe("isSidebarUtilityPage", () => {
  it("treats the Bots screen and its bot routes as utility pages", () => {
    expect(["/bots", "/bots/e/p", "/botsy"].map(isSidebarUtilityPage)).toEqual([true, true, false]);
  });
});

// The return locations are module state: these run before any test records one.
describe("back to the main app with no Bots page recorded", () => {
  it("closes a modal opened on a shell-less page to /bots", async () => {
    await using screen = await render(<ReturnControls />, { router: "/pair" });
    const router = screen.router!;
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    await settled(router, router.navigate({ href: "/settings/general" }));
    await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/bots"));
  });

  it("goes to /bots, never to the Code thread it was opened from", async () => {
    await using screen = await render(<ReturnControls />, { router: THREAD_PATH });
    const router = screen.router!;
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    await settled(router, router.navigate({ href: "/pull-requests" }));
    await userEvent.click(screen.getByRole("button", { name: "Back to app" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/bots"));
  });
});

describe("main app return location", () => {
  it("closes Usage without leaving the current document when the app started with history", async () => {
    await using screen = await render(<ReturnControls />, { router: "/" });
    const router = screen.router!;
    await settled(router, router.navigate({ href: BOT_PATH }));
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };
    using go = vi.spyOn(router.history, "go");

    await settled(router, router.navigate({ href: "/usage" }));
    await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(BOT_PATH));
    // Only the bot's own entry, never the entry before this document.
    expect(go.mock.calls).toEqual([[-1]]);
  });

  it("closes Settings on the document's first entry without adding a back stop", async () => {
    await using screen = await render(<ReturnControls />, { router: "/" });
    const router = screen.router!;
    await settled(router, router.navigate({ href: BOT_PATH }));
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    await settled(router, router.navigate({ href: "/settings/general" }));
    await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(BOT_PATH));

    router.history.forward();
    await vi.waitFor(() => expect(router.history.location.pathname).toBe(BOT_PATH));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(BOT_PATH));
    router.history.back();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("closes Settings and Usage opened on a Code thread to the last Bots page", async () => {
    await using screen = await render(<ReturnControls />, { router: BOT_PATH });
    const router = screen.router!;
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };
    using go = vi.spyOn(router.history, "go");

    for (const modal of ["/usage", "/settings/general"]) {
      await settled(router, router.navigate(assistantCitationNavigation(citation, null)));
      expect(router.state.location.pathname).toBe(THREAD_PATH);
      await settled(router, router.navigate({ href: modal }));
      await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
      await vi.waitFor(() => expect(router.state.location.pathname).toBe(BOT_PATH));
    }
    // History never steps back onto the Code thread.
    expect(go).not.toHaveBeenCalled();
  });

  it("leaves no stop on Settings for history back after it closes", async () => {
    const otherBotPath = "/bots/environment-one/project-two";
    await using screen = await render(<ReturnControls />, { router: BOT_PATH });
    const router = screen.router!;
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    await settled(router, router.navigate({ href: otherBotPath }));
    await settled(router, router.navigate({ href: "/settings/general" }));
    await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(otherBotPath));

    router.history.forward();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(otherBotPath));
    router.history.back();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(BOT_PATH));
    router.history.forward();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(otherBotPath));
    router.history.forward();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(otherBotPath));
  });
});

describe("back to the main app after a Bots page", () => {
  it("returns to the last Bots page, skipping Code threads opened since", async () => {
    await using screen = await render(<ReturnControls />, { router: BOT_PATH });
    const router = screen.router!;
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    await settled(router, router.navigate({ href: THREAD_PATH }));
    await settled(router, router.navigate({ href: "/pull-requests" }));
    await userEvent.click(screen.getByRole("button", { name: "Back to app" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(BOT_PATH));
  });
});
