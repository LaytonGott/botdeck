import {
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";

import { newMessageId, newProjectId, newThreadId } from "~/lib/utils";
import { readProject, waitForProject } from "~/state/entities";
import { filesystemEnvironment } from "~/state/filesystem";
import { projectEnvironment } from "~/state/projects";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { readNewBotSkillChoices, skillsForNewBot } from "../details/knowledge/newBotSkills";
import { useBotFolderFactory } from "../details/knowledge/useBotFolder";
import { readOwnerName } from "./ownerName";
import type { CreateBotDeps } from "./createBot";

function unwrap<A>(result: AtomCommandResult<A, unknown>): A {
  if (result._tag === "Success") return result.value;
  const error = squashAtomCommandFailure(result);
  throw error instanceof Error ? error : new Error(String(error));
}

export function useCreateBotDeps(): () => CreateBotDeps {
  const getMetadata = useAtomQueryRunner(filesystemEnvironment.getMetadata, {
    reportFailure: false,
    refresh: true,
  });
  const register = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const start = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const openFolder = useBotFolderFactory();

  return () => {
    const createdAt = new Date().toISOString();
    const projectId = newProjectId();
    const threadId = newThreadId();
    const messageId = newMessageId();
    let registered = false;
    const written = new Set<string>();
    return {
      owner: readOwnerName(),
      async pathExists(environmentId, path) {
        // If waitForProject timed out or the reply was lost, this attempt already owns the folder.
        registered ||= readProject({ environmentId, projectId }) !== null;
        if (registered) return false;
        return (
          unwrap(await getMetadata({ environmentId, input: { paths: [path] } })).entries[0] !== null
        );
      },
      async createProject({ environmentId, ...input }) {
        if (!registered) {
          unwrap(
            await register({
              environmentId,
              input: { ...input, projectId, createWorkspaceRootIfMissing: true },
            }),
          );
          registered = true;
        }
        const project = await waitForProject({ environmentId, projectId });
        return { projectId, workspaceRoot: project.workspaceRoot };
      },
      async writeFile({ environmentId, ...input }) {
        if (written.has(input.relativePath)) return;
        unwrap(await write({ environmentId, input }));
        written.add(input.relativePath);
      },
      async startChat({ environmentId, projectId, title, text, modelSelection, runtimeMode }) {
        const settings = {
          modelSelection,
          runtimeMode,
          interactionMode: "default",
          createdAt,
        } as const;
        unwrap(
          await start({
            environmentId,
            input: {
              ...settings,
              threadId,
              message: { messageId, role: "user", text, attachments: [] },
              bootstrap: {
                createThread: { ...settings, projectId, title, branch: null, worktreePath: null },
              },
            },
          }),
        );
        return { threadId };
      },
      now: () => createdAt,
      // Only skills the user chose in this app: nothing in a bot's folder can add one.
      newBotSkills: (environmentId) =>
        skillsForNewBot(environmentId, readNewBotSkillChoices(), (workspaceRoot) =>
          openFolder({ environmentId, workspaceRoot }),
        ),
    };
  };
}
