import { RegistryContext } from "@effect/atom-react";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import { RuntimeRequestId, type ProviderRequestKind } from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { render, type RenderOptions } from "../../../test/render";
import { makeBot } from "../testing/fixtures";
import { BotPendingCards } from "./BotPendingCards";

const { respondToUserInput, respondToApproval, useEnvironmentScope } = vi.hoisted(() => ({
  respondToUserInput: vi.fn(),
  respondToApproval: vi.fn(),
  useEnvironmentScope: vi.fn(() => true),
}));
const approvalId = RuntimeRequestId.make("calendar-access");
const inputId = RuntimeRequestId.make("calendar-date");
const createdAt = "2026-12-05T12:00:00Z";
const UNAVAILABLE_APPROVAL = "This approval can't be answered here.";
const APPROVAL_VARIANTS: ReadonlyArray<{
  kind: ProviderRequestKind;
  detail: string | null;
  title: string;
  decline: string;
  accept: string;
}> = [
  {
    kind: "command",
    detail: "pnpm test",
    title: "Scout wants to run a command",
    decline: "Don't allow",
    accept: "Allow",
  },
  {
    kind: "file-change",
    detail: "src/rules.ts",
    title: "Scout wants to change files",
    decline: "Don't allow",
    accept: "Allow",
  },
  {
    kind: "file-read",
    detail: "notes.md",
    title: "Scout wants to read files",
    decline: "Don't allow",
    accept: "Allow",
  },
  {
    kind: "mcp-elicitation",
    detail: "Connect calendar MCP",
    title: "Scout wants to use a tool",
    decline: "Decline",
    accept: "Approve",
  },
  {
    kind: "permission",
    detail: "Read the shared calendar",
    title: "Scout wants to use a tool",
    decline: "Decline",
    accept: "Approve",
  },
];

let pendingAtom = Atom.make<PendingThreadRequests>({ approvals: [], userInputs: [] });

vi.mock("~/state/threads", () => ({
  environmentThreadDetails: { pendingRequestsAtom: () => pendingAtom },
  threadEnvironment: { respondToUserInput, respondToApproval },
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope,
}));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: (command: unknown) => command }));

async function renderFallback(
  value: PendingThreadRequests,
  { canOperate = true, ...options }: RenderOptions & { canOperate?: boolean } = {},
) {
  respondToUserInput.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  respondToApproval.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  useEnvironmentScope.mockReset().mockReturnValue(canOperate);
  const bot = makeBot();
  const ref = bot.chatRef!;
  const registry = AtomRegistry.make();
  pendingAtom = Atom.make<PendingThreadRequests>(value);
  const screen = await render(
    <RegistryContext.Provider value={registry}>
      <BotPendingCards bot={bot} chatRef={ref} />
    </RegistryContext.Provider>,
    options,
  );
  return {
    bot,
    ref,
    screen,
    async [Symbol.asyncDispose]() {
      try {
        await screen[Symbol.asyncDispose]();
      } finally {
        registry.dispose();
      }
    },
  };
}

it("dispatches approval decisions and a text-only answer from the chat", async () => {
  await using mounted = await renderFallback({
    approvals: [
      {
        requestId: approvalId,
        requestKind: "permission",
        createdAt,
        detail: "Read the shared calendar",
        responseCapability: "live",
      },
    ],
    userInputs: [
      {
        requestId: inputId,
        createdAt,
        dismissible: false,
        responseCapability: "live",
        questions: [
          {
            id: "date",
            header: "Calendar",
            question: "When should I move the review?",
            options: [],
            multiSelect: false,
          },
        ],
      },
    ],
  });
  const { screen, ref } = mounted;
  await expect.element(screen.getByText("Read the shared calendar")).toBeVisible();
  await expect.element(screen.getByText(UNAVAILABLE_APPROVAL)).not.toBeInTheDocument();
  for (const [button, decision] of [
    ["Approve", "accept"],
    ["Decline", "decline"],
  ] as const) {
    await screen.getByRole("button", { name: button, exact: true }).click();
    expect(respondToApproval).toHaveBeenLastCalledWith({
      environmentId: ref.environmentId,
      input: { threadId: ref.threadId, requestId: approvalId, decision },
    });
  }
  await screen.getByRole("textbox", { name: "Your answer" }).fill("Friday");
  await screen.getByRole("button", { name: "Send your answer" }).click();
  expect(respondToUserInput).toHaveBeenCalledExactlyOnceWith({
    environmentId: ref.environmentId,
    input: { threadId: ref.threadId, requestId: inputId, answers: { date: "Friday" } },
  });
});

it.each([
  { label: "without operate scope", canOperate: false, responseCapability: "live" as const },
  {
    label: "for non-live requests",
    canOperate: true,
    responseCapability: "not_resumable" as const,
  },
])(
  "explains unavailable approvals and disables both buttons $label across every variant",
  async ({ canOperate, responseCapability }) => {
    for (const variant of APPROVAL_VARIANTS) {
      const requestId = RuntimeRequestId.make(`unavailable-${variant.kind}`);
      await using mounted = await renderFallback(
        {
          approvals: [
            {
              requestId,
              requestKind: variant.kind,
              createdAt,
              ...(variant.detail ? { detail: variant.detail } : {}),
              responseCapability,
            },
          ],
          userInputs: [],
        },
        { canOperate },
      );
      const card = mounted.screen.getByRole("region", { name: variant.title });
      await expect.element(card).toBeVisible();
      await expect.element(card).toHaveAttribute("aria-busy", "false");
      await expect.element(card.getByText(UNAVAILABLE_APPROVAL)).toBeVisible();
      await expect
        .element(card.getByRole("button", { name: variant.decline, exact: true }))
        .toBeDisabled();
      await expect
        .element(card.getByRole("button", { name: variant.accept, exact: true }))
        .toBeDisabled();
      expect(respondToApproval).not.toHaveBeenCalled();
    }
  },
);

it("answers every live approval variant and distinguishes an in-flight response from unavailable actions", async () => {
  for (const variant of APPROVAL_VARIANTS) {
    const requestId = RuntimeRequestId.make(`live-${variant.kind}`);
    await using mounted = await renderFallback({
      approvals: [
        {
          requestId,
          requestKind: variant.kind,
          createdAt,
          ...(variant.detail ? { detail: variant.detail } : {}),
          responseCapability: "live",
        },
      ],
      userInputs: [],
    });
    const { screen, ref } = mounted;
    const card = screen.getByRole("region", { name: variant.title });
    const decline = card.getByRole("button", { name: variant.decline, exact: true });
    const accept = card.getByRole("button", { name: variant.accept, exact: true });
    await expect.element(decline).toBeEnabled();
    await expect.element(accept).toBeEnabled();
    await expect.element(card.getByText(UNAVAILABLE_APPROVAL)).not.toBeInTheDocument();

    const inflight = Promise.withResolvers<ReturnType<typeof AsyncResult.success>>();
    respondToApproval.mockReturnValueOnce(inflight.promise);
    await accept.click();
    await expect.element(card).toHaveAttribute("aria-busy", "true");
    await expect.element(decline).toBeDisabled();
    await expect.element(accept).toBeDisabled();
    await expect.element(card.getByText(UNAVAILABLE_APPROVAL)).not.toBeInTheDocument();

    inflight.resolve(AsyncResult.success(undefined));
    await expect.element(card).toHaveAttribute("aria-busy", "false");
    expect(respondToApproval).toHaveBeenLastCalledWith({
      environmentId: ref.environmentId,
      input: { threadId: ref.threadId, requestId, decision: "accept" },
    });

    await decline.click();
    expect(respondToApproval).toHaveBeenLastCalledWith({
      environmentId: ref.environmentId,
      input: { threadId: ref.threadId, requestId, decision: "decline" },
    });
  }
});

it("localizes the unavailable approval explanation from the translation catalog", async () => {
  await using mounted = await renderFallback(
    {
      approvals: [
        {
          requestId: approvalId,
          requestKind: "command",
          createdAt,
          detail: "pnpm test",
          responseCapability: "not_resumable",
        },
      ],
      userInputs: [],
    },
    { locale: "de" },
  );
  await expect.element(mounted.screen.getByText(UNAVAILABLE_APPROVAL)).not.toBeInTheDocument();
  await expect
    .element(mounted.screen.getByText("Diese Genehmigung kann hier nicht beantwortet werden."))
    .toBeVisible();
});
