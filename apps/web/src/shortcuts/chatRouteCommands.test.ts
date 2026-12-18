import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { AnyRouter } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";

import * as commandPalette from "../commandPaletteBus";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import * as previewActions from "../components/preview/previewActionBus";
import * as threadActions from "../lib/chatThreadActions";
import * as previewFocus from "../lib/previewFocus";
import { useRightPanelStore } from "../rightPanelStore";
import * as session from "../state/session";
import { installChatRouteCommands } from "./chatRouteCommands";
import * as dispatcher from "./dispatcher";

describe("new thread commands", () => {
  it("binds none of the new-thread shortcuts: bots start their own chats", () => {
    using openPicker = vi.spyOn(commandPalette, "openCommandPalette").mockImplementation(() => {});
    using startLocal = vi.spyOn(threadActions, "startNewThreadFromContext").mockResolvedValue(true);
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});
    const router = {
      state: { matches: [{ routeId: "/_chat/bots", pathname: "/bots", params: {} }] },
    } as unknown as AnyRouter;
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));

    const commands = register.mock.calls[0]![0];
    for (const command of ["chat.new", "chat.newLocal", "chat.newWithoutProject"] as const) {
      expect(commands[command]).toBeUndefined();
    }
    expect(openPicker).not.toHaveBeenCalled();
    expect(startLocal).not.toHaveBeenCalled();
  });
});

describe("preview commands", () => {
  it("reads the active thread's right panel visibility at shortcut time", () => {
    const threadRef = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("panel-thread"));
    const router = {
      state: { matches: [{ params: threadRef }] },
    } as unknown as AnyRouter;
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});
    using stack = new DisposableStack();
    const panels = useRightPanelStore.getState();
    stack.defer(() => useRightPanelStore.setState(panels, true));
    stack.defer(installChatRouteCommands(router));
    const readContext = register.mock.calls[0]![1]!.context!;

    panels.toggle(threadRef, "diff");
    expect(readContext()).toMatchObject({ rightPanelOpen: true, previewOpen: false });

    panels.close(threadRef);
    expect(readContext()).toMatchObject({ rightPanelOpen: false, previewOpen: false });
  });

  it.each([
    { command: "preview.find", action: "find" },
    { command: "preview.refresh", action: "refresh" },
    { command: "preview.focusUrl", action: "focus-url" },
  ] as const)("$command reaches the right panel on a draft thread", ({ command, action }) => {
    const draftId = DraftId.make("draft-1");
    useComposerDraftStore
      .getState()
      .setProjectDraftThreadId(
        { environmentId: EnvironmentId.make("local"), projectId: ProjectId.make("active") },
        draftId,
      );
    using stack = new DisposableStack();
    stack.defer(() => useComposerDraftStore.getState().clearDraftThread(draftId));
    using _focus = vi.spyOn(previewFocus, "isPanelFindAvailable").mockReturnValue(true);
    using _scope = vi.spyOn(session, "readEnvironmentScope").mockReturnValue(true);
    using dispatch = vi.spyOn(previewActions, "dispatchPreviewAction").mockImplementation(() => {});
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});
    const router = {
      state: { matches: [{ routeId: "/_chat/draft/$draftId", params: { draftId } }] },
    } as unknown as AnyRouter;
    stack.defer(installChatRouteCommands(router));
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as KeyboardEvent;

    register.mock.calls[0]![0][command]!(event);

    expect(dispatch).toHaveBeenCalledWith(action);
  });

  it("preview.find leaves the key unclaimed on non-thread chat routes", () => {
    using _focus = vi.spyOn(previewFocus, "isPanelFindAvailable").mockReturnValue(true);
    using dispatch = vi.spyOn(previewActions, "dispatchPreviewAction").mockImplementation(() => {});
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});
    const router = {
      state: { matches: [{ routeId: "/_chat/pull-requests", params: {} }] },
    } as unknown as AnyRouter;
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as KeyboardEvent;

    const result = register.mock.calls[0]![0]["preview.find"]!(event);

    expect(result).toBe(false);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
