import type { ProjectReadFileResult, ScopedProjectRef } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import { useProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { makeBot } from "../testing/fixtures";
import { useBotMemory } from "./useBotMemory";

vi.mock("~/state/entities", () => ({ useProject: vi.fn() }));
vi.mock("~/state/projects", () => ({ projectEnvironment: { readFile: vi.fn() } }));

function renderMemory(ref: ScopedProjectRef | null) {
  let state: ReturnType<typeof useBotMemory> | null = null;
  function Probe() {
    state = useBotMemory(ref);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return state;
}

it.each([
  { exists: undefined, contents: "# Findings", text: "# Findings" },
  { exists: true, contents: "", text: "" },
  { exists: false, contents: "", text: null },
])(
  "reads optional memory from its own workspace (exists=$exists)",
  ({ exists, contents, text }) => {
    const bot = makeBot({ environmentId: "remote" });
    vi.mocked(useProject).mockReturnValue(bot.project);
    vi.mocked(projectEnvironment.readFile).mockReturnValue(
      Atom.make(
        AsyncResult.success({
          relativePath: "MEMORY.md",
          contents,
          exists,
          byteLength: contents.length,
          truncated: false,
        }),
      ),
    );
    expect(renderMemory(bot.ref)).toEqual({ text, isPending: false, error: null });
    expect(useProject).toHaveBeenCalledWith(bot.ref);
    expect(projectEnvironment.readFile).toHaveBeenCalledWith({
      environmentId: bot.ref.environmentId,
      input: { cwd: bot.project.workspaceRoot, relativePath: "MEMORY.md", allowMissing: true },
    });
  },
);

it("distinguishes a pending read and a failed read from a missing file", () => {
  const bot = makeBot();
  vi.mocked(useProject).mockReturnValue(bot.project);
  vi.mocked(projectEnvironment.readFile)
    .mockReturnValueOnce(Atom.make(AsyncResult.initial(true)))
    .mockReturnValueOnce(
      Atom.make(AsyncResult.failure<ProjectReadFileResult>(Cause.die(new Error("Read failed")))),
    );
  expect(renderMemory(bot.ref)).toEqual({ text: null, isPending: true, error: null });
  expect(renderMemory(bot.ref)).toEqual({ text: null, isPending: false, error: "Read failed" });
});

it("does not start a read when closed", () => {
  vi.mocked(useProject).mockReturnValue(null);
  vi.mocked(projectEnvironment.readFile).mockClear();
  expect(renderMemory(null)).toEqual({ text: null, isPending: false, error: null });
  expect(projectEnvironment.readFile).not.toHaveBeenCalled();
});
