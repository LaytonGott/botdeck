import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { useEffect, useState } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";

import type { Bot } from "../../botRoster";
import {
  type BotEnvironment,
  classifyBotEnvironment,
  type EnvironmentEntry,
  walkBotFolder,
} from "./botEnvironment";

export interface BotEnvironmentState {
  /** The sorted folder, or null until the first walk finishes. */
  readonly environment: BotEnvironment | null;
  /** Walks the folder again, after a save or a new skill. */
  readonly reload: () => void;
}

/**
 * Walks the bot's folder, a level at a time, each time `active` turns on (a view that shows the
 * folder is entered) and on `reload`. While inactive it keeps the last walk and reads nothing.
 */
export function useBotEnvironment(bot: Bot, active: boolean): BotEnvironmentState {
  const { environmentId, workspaceRoot: cwd } = bot.project;
  const [generation, setGeneration] = useState(0);
  const [environment, setEnvironment] = useState<BotEnvironment | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the bot's folder from the server; a newer walk or unmount drops the older answer
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const list = async (directoryPath: string): Promise<readonly EnvironmentEntry[]> => {
      const listed = await executeAtomQuery(
        appAtomRegistry,
        projectEnvironment.listEntries({ environmentId, input: { cwd, directoryPath } }),
        { refresh: true, reportFailure: false, reportDefect: false },
      );
      return listed._tag === "Success" ? listed.value.entries : [];
    };
    void walkBotFolder(list, { isCancelled: () => cancelled }).then((walk) => {
      if (!cancelled) setEnvironment(classifyBotEnvironment(walk));
    });
    return () => {
      cancelled = true;
    };
    // `generation` is the reload request: a bump walks the folder again.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the reload trigger
  }, [environmentId, cwd, generation, active]);

  return {
    // A walk for an older generation still shows until the new one lands, so rows do not blink.
    environment,
    reload: () => setGeneration((value) => value + 1),
  };
}
