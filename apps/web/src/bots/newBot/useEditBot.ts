import { useAtomValue } from "@effect/atom-react";
import type { ScopedProjectRef } from "@t3tools/contracts";
import { modelSelectionsEqual } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { m } from "~/i18n/messages";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { BOT_MANIFEST_PATH } from "../botRoster";
import type { BotAvatarSpec } from "../botManifest";
import { BOT_MESSAGES } from "../contracts/botMessages";
import { botManifestReadsAtom } from "../useBots";
import type { BotFormValues } from "./botFormValues";
import { buildEditBotWrites, editableValuesForBot } from "./editBot";

type SaveResult = { ok: true } | { ok: false; message: string };

export function useEditBot(ref: ScopedProjectRef | null): {
  readonly initialValues: BotFormValues | null;
  readonly initialAvatar: BotAvatarSpec | null;
  readonly isPending: boolean;
  readonly error: string | null;
  save(values: BotFormValues, avatar?: BotAvatarSpec | null): Promise<SaveResult>;
} {
  const gt = useGT();
  const project = useProject(ref);
  const [read] = useAtomValue(botManifestReadsAtom(project ? [project] : []));
  const agents = useEnvironmentQuery(
    project
      ? projectEnvironment.readFile({
          environmentId: project.environmentId,
          input: { cwd: project.workspaceRoot, relativePath: "AGENTS.md", allowMissing: true },
        })
      : null,
  );
  const environmentId = project?.environmentId;
  const workspaceRoot = project?.workspaceRoot;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-reads AGENTS.md from disk as the editor opens: the bot may have added sections since it was cached, and a save writes the whole file
  useEffect(() => {
    if (!environmentId || !workspaceRoot) return;
    appAtomRegistry.refresh(
      projectEnvironment.readFile({
        environmentId,
        input: { cwd: workspaceRoot, relativePath: "AGENTS.md", allowMissing: true },
      }),
    );
  }, [environmentId, workspaceRoot]);
  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const update = useOrchestrationCommand(projectEnvironment.update, { reportFailure: false });
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const manifest = read?.manifest;
  let error: string | null = null;
  if (agents.error !== null || (read && !read.pending && (read.failed || !manifest))) {
    error = gt`Could not read the bot settings.`;
  } else if (agents.isSuccess && !agents.isPending && agents.data?.truncated) {
    error = gt`The bot instructions are too long to edit here.`;
  }
  const editable =
    project && manifest && error === null && agents.isSuccess && !agents.isPending && agents.data
      ? editableValuesForBot(
          { project, manifest },
          agents.data.exists === false ? null : agents.data.contents,
        )
      : null;
  const initialAvatar = editable?.avatar ?? null;
  const initialValues: BotFormValues | null =
    editable && project
      ? {
          name: editable.name,
          title: editable.title,
          description: editable.description,
          rules: editable.rules,
          modelSelection: editable.modelSelection,
          environmentId: project.environmentId,
        }
      : null;

  async function persist(values: BotFormValues, avatar: BotAvatarSpec | null): Promise<SaveResult> {
    if (!project || !manifest || !initialValues) {
      return { ok: false, message: error ?? m(BOT_MESSAGES.selectBot) };
    }
    const { environmentId, id: projectId, workspaceRoot: cwd } = project;
    const currentAgents = agents.data?.exists === false ? null : (agents.data?.contents ?? null);
    for (const write of buildEditBotWrites({ manifest }, { ...values, avatar }, currentAgents)) {
      const result = await writeFile({ environmentId, input: { cwd, ...write } });
      if (result._tag === "Failure") {
        return { ok: false, message: formatEnvironmentQueryError(result.cause) };
      }
    }
    const previous = project.defaultModelSelection;
    const next = values.modelSelection;
    if (previous && next ? !modelSelectionsEqual(previous, next) : previous !== next) {
      const result = await update({
        environmentId,
        input: { projectId, defaultModelSelection: next },
      });
      if (result._tag === "Failure") {
        return { ok: false, message: formatEnvironmentQueryError(result.cause) };
      }
    }
    for (const relativePath of [BOT_MANIFEST_PATH, "AGENTS.md"]) {
      appAtomRegistry.refresh(
        projectEnvironment.readFile({
          environmentId,
          input: { cwd, relativePath, allowMissing: true },
        }),
      );
    }
    return { ok: true };
  }

  async function save(
    values: BotFormValues,
    avatar: BotAvatarSpec | null = initialAvatar,
  ): Promise<SaveResult> {
    if (inFlight.current) return { ok: false, message: gt`Saving…` };
    inFlight.current = true;
    setSaving(true);
    return persist(values, avatar).finally(() => {
      inFlight.current = false;
      setSaving(false);
    });
  }

  return {
    initialValues,
    initialAvatar,
    isPending: saving || !!read?.pending || agents.isPending,
    error,
    save,
  };
}
