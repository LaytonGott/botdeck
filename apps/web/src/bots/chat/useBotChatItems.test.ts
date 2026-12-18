import { EMPTY_THREAD_HISTORY_META } from "@t3tools/client-runtime/state/thread-history-merge";
import { MessageId, NodeId, RunId, type ScopedThreadRef } from "@t3tools/contracts";
import { GTProvider } from "gt-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import { initializeI18n } from "~/i18n/initializeI18n";
import {
  useQuietThreadProjection,
  useThreadError,
  useThreadHistory,
  useThreadStatus,
  useThreadVisibleTurnItems,
} from "~/state/entities";
import { makeStreamingTimelineFixture, makeThreadProjectionFixture } from "~/test-fixtures";
import { makeBot } from "../testing/fixtures";
import { useBotChatItems, type BotChatItemsState } from "./useBotChatItems";

const { loadEarlierHistory } = vi.hoisted(() => ({ loadEarlierHistory: vi.fn() }));
vi.mock("~/state/entities", () => ({
  useQuietThreadProjection: vi.fn(),
  useThreadError: vi.fn(),
  useThreadHistory: vi.fn(),
  useThreadStatus: vi.fn(),
  useThreadVisibleTurnItems: vi.fn(),
}));
vi.mock("~/state/threads", () => ({ threadEnvironment: { loadEarlierHistory } }));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: (command: unknown) => command }));

function renderChat(ref: ScopedThreadRef): BotChatItemsState {
  let state: BotChatItemsState | undefined;
  function Probe() {
    state = useBotChatItems(ref);
    return null;
  }
  initializeI18n();
  renderToStaticMarkup(
    createElement(GTProvider, { locale: "en", translations: {} }, createElement(Probe)),
  );
  if (!state) throw new Error("Chat hook did not render");
  return state;
}

function setup() {
  const ref = makeBot({ environmentId: "remote" }).chatRef!;
  const projection = makeThreadProjectionFixture();
  vi.mocked(useQuietThreadProjection).mockReturnValue({
    environmentId: ref.environmentId,
    projection,
  });
  vi.mocked(useThreadStatus).mockReturnValue("cached");
  vi.mocked(useThreadError).mockReturnValue(null);
  vi.mocked(useThreadHistory).mockReturnValue(EMPTY_THREAD_HISTORY_META);
  vi.mocked(useThreadVisibleTurnItems).mockReturnValue([]);
  loadEarlierHistory.mockClear();
  return { ref, projection };
}

it("waits for a projection, shows cached history during sync, and reports thread errors", () => {
  const { ref } = setup();
  vi.mocked(useThreadStatus).mockReturnValue("synchronizing");
  vi.mocked(useQuietThreadProjection).mockReturnValueOnce(null);
  expect(renderChat(ref)).toMatchObject({ status: "loading", working: false, items: [] });
  expect(renderChat(ref)).toMatchObject({ status: "ready", working: false });
  vi.mocked(useThreadError).mockReturnValue("Disconnected");
  expect(renderChat(ref).status).toBe("error");
  vi.mocked(useQuietThreadProjection).mockReturnValueOnce(null);
  expect(renderChat(ref).status).toBe("error");
});

it("reads streamed text from visible items and working state from the running projection", () => {
  const { ref, projection } = setup();
  const { visibleTurnItems } = makeStreamingTimelineFixture("Hello");
  vi.mocked(useThreadVisibleTurnItems).mockReturnValue(visibleTurnItems);
  vi.mocked(useQuietThreadProjection).mockReturnValue({
    environmentId: ref.environmentId,
    projection: {
      ...projection,
      runs: [
        {
          id: RunId.make("live-run"),
          threadId: ref.threadId,
          ordinal: 1,
          providerInstanceId: projection.thread.providerInstanceId,
          modelSelection: projection.thread.modelSelection,
          providerThreadId: null,
          userMessageId: MessageId.make("live-user"),
          rootNodeId: null,
          activeAttemptId: null,
          status: "running",
          requestedAt: projection.updatedAt,
          startedAt: projection.updatedAt,
          completedAt: null,
          checkpointId: null,
          contextHandoffId: null,
        },
      ],
    },
  });
  const state = renderChat(ref);
  expect(state.working).toBe(true);
  expect(state.items.at(-1)).toMatchObject({
    kind: "message",
    role: "bot",
    text: "Hello",
    streaming: true,
  });
  expect(useThreadVisibleTurnItems).toHaveBeenCalledWith(ref);
});

it("recognizes work in a provider child thread without a run", () => {
  const { ref, projection } = setup();
  const id = NodeId.make("root");
  vi.mocked(useQuietThreadProjection).mockReturnValue({
    environmentId: ref.environmentId,
    projection: {
      ...projection,
      thread: {
        ...projection.thread,
        creationSource: "provider",
        lineage: { ...projection.thread.lineage, relationshipToParent: "subagent" },
      },
      nodes: [
        {
          id,
          rootNodeId: id,
          threadId: ref.threadId,
          runId: null,
          parentNodeId: null,
          kind: "root_turn",
          status: "running",
          countsForRun: false,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          runtimeRequestId: null,
          checkpointScopeId: null,
          startedAt: projection.updatedAt,
          completedAt: null,
        },
      ],
    },
  });
  expect(renderChat(ref).working).toBe(true);
});

it("loads one earlier page from the selected environment when history is available", () => {
  const { ref } = setup();
  const end = renderChat(ref);
  expect(end.hasEarlier).toBe(false);
  end.loadEarlier();
  const history = { ...EMPTY_THREAD_HISTORY_META, hasMoreHistory: true, historyCursor: "previous" };
  vi.mocked(useThreadHistory).mockReturnValue(history);
  const state = renderChat(ref);
  expect(state.hasEarlier).toBe(true);
  state.loadEarlier();
  vi.mocked(useThreadHistory).mockReturnValue({ ...history, loading: true });
  renderChat(ref).loadEarlier();
  expect(loadEarlierHistory.mock.calls).toEqual([
    [{ environmentId: ref.environmentId, input: { threadId: ref.threadId } }],
  ]);
});
