import type { ProjectReadFileResult, ScopedProjectRef } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { GTProvider } from "gt-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import { initializeI18n } from "~/i18n/initializeI18n";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { makeBot } from "../testing/fixtures";
import { botManifestReadsAtom } from "../useBots";
import { EMPTY_BOT_FORM_VALUES } from "./botFormValues";
import { buildEditBotWrites } from "./editBot";
import { useEditBot } from "./useEditBot";

const { writeFile, update } = vi.hoisted(() => ({ writeFile: vi.fn(), update: vi.fn() }));
vi.mock("~/state/entities", () => ({ useProject: vi.fn() }));
vi.mock("../useBots", () => ({ botManifestReadsAtom: vi.fn() }));
vi.mock("~/state/projects", () => ({
  projectEnvironment: { readFile: vi.fn(), writeFile, update },
}));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: (command: unknown) => command }));
vi.mock("~/state/use-orchestration-command", () => ({
  useOrchestrationCommand: (command: unknown) => command,
}));
vi.mock("~/rpc/atomRegistry", () => ({ appAtomRegistry: { refresh: vi.fn() } }));

function renderEdit(ref: ScopedProjectRef | null): ReturnType<typeof useEditBot> {
  let state: ReturnType<typeof useEditBot> | null = null;
  function Probe() {
    state = useEditBot(ref);
    return null;
  }
  initializeI18n();
  renderToStaticMarkup(
    createElement(GTProvider, { locale: "en", translations: {} }, createElement(Probe)),
  );
  if (!state) throw new Error("Edit hook did not render");
  return state;
}

function setup() {
  vi.clearAllMocks();
  const bot = makeBot({ environmentId: "remote" });
  const { environmentId } = bot.ref;
  const cwd = bot.project.workspaceRoot;
  const contents = "## Your rules\n- Cite sources";
  const agents = Atom.make(
    AsyncResult.success({
      relativePath: "AGENTS.md",
      contents,
      byteLength: contents.length,
      truncated: false,
    }),
  );
  const manifest = Atom.make(AsyncResult.initial<ProjectReadFileResult>());
  vi.mocked(projectEnvironment.readFile).mockImplementation(({ input }) =>
    input.relativePath === ".bot/bot.json" ? manifest : agents,
  );
  vi.mocked(useProject).mockReturnValue(bot.project);
  vi.mocked(botManifestReadsAtom).mockReturnValue(
    Atom.make([{ manifest: bot.manifest, failed: false, pending: false }]),
  );
  writeFile.mockResolvedValue(AsyncResult.success({}));
  update.mockResolvedValue(AsyncResult.success({}));
  return { bot, environmentId, cwd, manifest, agents };
}

it("waits for AGENTS.md and combines its rules with the selected project's manifest", () => {
  const { bot, environmentId, cwd } = setup();
  vi.mocked(projectEnvironment.readFile).mockReturnValueOnce(Atom.make(AsyncResult.initial(true)));
  expect(renderEdit(bot.ref)).toMatchObject({ initialValues: null, isPending: true, error: null });
  expect(renderEdit(bot.ref)).toMatchObject({
    initialValues: {
      name: bot.manifest.name,
      title: bot.manifest.title,
      description: bot.manifest.description,
      rules: "Cite sources",
      modelSelection: { instanceId: bot.manifest.provider, model: bot.manifest.model },
      environmentId,
    },
    isPending: false,
    error: null,
  });
  expect(useProject).toHaveBeenCalledWith(bot.ref);
  expect(botManifestReadsAtom).toHaveBeenCalledWith([bot.project]);
  expect(projectEnvironment.readFile).toHaveBeenCalledWith({
    environmentId,
    input: { cwd, relativePath: "AGENTS.md", allowMissing: true },
  });
});

async function expectReadFailure(edit: ReturnType<typeof useEditBot>, message: string) {
  expect(edit).toMatchObject({ initialValues: null, isPending: false, error: message });
  expect(await edit.save(EMPTY_BOT_FORM_VALUES)).toEqual({ ok: false, message });
  expect(writeFile).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
}

it("reports a failed or truncated AGENTS.md read without offering partial rules", async () => {
  const { bot } = setup();
  vi.mocked(projectEnvironment.readFile)
    .mockReturnValueOnce(
      Atom.make(
        AsyncResult.failure<ProjectReadFileResult>(
          Cause.die(new Error("Access denied: AGENTS.md")),
        ),
      ),
    )
    .mockReturnValueOnce(
      Atom.make(
        AsyncResult.success({
          relativePath: "AGENTS.md",
          contents: "## Your rules\n- Partial",
          byteLength: 100,
          truncated: true,
        }),
      ),
    );
  await expectReadFailure(renderEdit(bot.ref), "Could not read the bot settings.");
  await expectReadFailure(renderEdit(bot.ref), "The bot instructions are too long to edit here.");
});

it.each([true, false])(
  "reports an unreadable manifest (failed read with a cached manifest: %s)",
  async (failed) => {
    const { bot } = setup();
    vi.mocked(botManifestReadsAtom).mockReturnValue(
      Atom.make([{ manifest: failed ? bot.manifest : null, failed, pending: false }]),
    );
    await expectReadFailure(renderEdit(bot.ref), "Could not read the bot settings.");
  },
);

it("writes the templates in order, updates the project model and refreshes the two scoped reads", async () => {
  const { bot, environmentId, cwd, manifest, agents } = setup();
  const edit = renderEdit(bot.ref);
  const values = {
    ...edit.initialValues!,
    name: "New name",
    rules: "New rules",
    modelSelection: { ...edit.initialValues!.modelSelection!, model: "new-model" },
  };
  const readFile = vi.mocked(projectEnvironment.readFile);
  readFile.mockClear();
  expect(await edit.save(values)).toEqual({ ok: true });
  expect(writeFile.mock.calls).toEqual(
    buildEditBotWrites(bot, { ...values, avatar: null }).map((write) => [
      { environmentId, input: { cwd, ...write } },
    ]),
  );
  expect(update.mock.calls).toEqual([
    [
      {
        environmentId,
        input: { projectId: bot.ref.projectId, defaultModelSelection: values.modelSelection },
      },
    ],
  ]);
  expect(writeFile.mock.invocationCallOrder.at(-1)!).toBeLessThan(
    update.mock.invocationCallOrder[0]!,
  );
  expect(readFile.mock.calls).toEqual(
    [".bot/bot.json", "AGENTS.md"].map((relativePath) => [
      { environmentId, input: { cwd, relativePath, allowMissing: true } },
    ]),
  );
  expect(vi.mocked(appAtomRegistry.refresh).mock.calls).toEqual([[manifest], [agents]]);
});

it("skips the project mutation when the selection still matches the project default", async () => {
  const { bot } = setup();
  const selection = renderEdit(bot.ref).initialValues!.modelSelection!;
  vi.mocked(useProject).mockReturnValue({ ...bot.project, defaultModelSelection: selection });
  const edit = renderEdit(bot.ref);
  expect(await edit.save({ ...edit.initialValues!, modelSelection: { ...selection } })).toEqual({
    ok: true,
  });
  expect(update).not.toHaveBeenCalled();
});

it("stops at the failed write and returns its message so the edit can be retried", async () => {
  const { bot } = setup();
  const edit = renderEdit(bot.ref);
  writeFile
    .mockResolvedValueOnce(AsyncResult.success({}))
    .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Disk full"))));
  expect(await edit.save(edit.initialValues!)).toEqual({ ok: false, message: "Disk full" });
  expect(writeFile).toHaveBeenCalledTimes(2);
  expect(update).not.toHaveBeenCalled();
  expect(appAtomRegistry.refresh).not.toHaveBeenCalled();
  expect(await edit.save(edit.initialValues!)).toEqual({ ok: true });
});

it("round-trips the avatar: loads it, keeps it when unchanged, writes a new pick and removes it on reset", async () => {
  const { bot } = setup();
  const avatar = { shape: "hexagon", color: "teal" } as const;
  vi.mocked(botManifestReadsAtom).mockReturnValue(
    Atom.make([{ manifest: { ...bot.manifest, avatar }, failed: false, pending: false }]),
  );
  const edit = renderEdit(bot.ref);
  expect(edit.initialAvatar).toEqual(avatar);
  const manifestWrite = () =>
    JSON.parse(writeFile.mock.calls.at(-1)![0].input.contents) as Record<string, unknown>;

  await edit.save(edit.initialValues!);
  expect(manifestWrite()).toMatchObject({ avatar });
  const pick = { shape: "diamond", color: "pink" } as const;
  await edit.save(edit.initialValues!, pick);
  expect(manifestWrite()).toMatchObject({ avatar: pick });
  await edit.save(edit.initialValues!, null);
  expect(manifestWrite()).not.toHaveProperty("avatar");
});
