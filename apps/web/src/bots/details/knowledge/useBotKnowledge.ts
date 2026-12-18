import { RegistryContext } from "@effect/atom-react";
import { useContext, useEffect, useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";

import type { Bot } from "../../botRoster";
import { useBots } from "../../useBots";
import { type BotFolder, type BotSkill, listBotSkills } from "./botSkills";
import {
  chosenNamesIn,
  NEW_BOT_SKILLS_STORAGE_KEY,
  type NewBotSkillChoice,
  NewBotSkillChoices,
} from "./newBotSkills";
import { makeBotFolder, refreshAgentsFile } from "./useBotFolder";
import { type AgentsChangeResult, changeAgentsFile } from "./knowledgeActions";

/** The bot's AGENTS.md as the app has it cached; null while it is read. */
export function useAgentsText(bot: Bot): { text: string | null; failed: boolean } {
  const agents = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId: bot.project.environmentId,
      input: { cwd: bot.project.workspaceRoot, relativePath: "AGENTS.md", allowMissing: true },
    }),
  );
  const data = agents.data && !agents.isPending ? agents.data : null;
  return {
    text: data ? (data.exists === false ? "" : data.contents) : null,
    failed: agents.error !== null && agents.error !== undefined,
  };
}

export interface BotFolders {
  readonly folder: BotFolder;
  /** The other bots on the same machine, by name. */
  readonly others: readonly { readonly name: string; readonly folder: BotFolder }[];
}

/** This bot's folder and the other bots' folders on its machine. */
export function useBotFolders(bot: Bot): BotFolders {
  const registry = useContext(RegistryContext);
  const { bots } = useBots();
  const { environmentId } = bot.project;
  return {
    folder: makeBotFolder(registry, bot.project),
    others: bots
      .filter(
        (other) =>
          other.project.environmentId === environmentId &&
          other.project.workspaceRoot !== bot.project.workspaceRoot,
      )
      .map((other) => ({
        name: other.manifest.name,
        folder: makeBotFolder(registry, other.project),
      })),
  };
}

/** Writes a change to AGENTS.md, then has every view read it again. */
export async function saveAgentsChange(
  bot: Bot,
  folder: BotFolder,
  change: (agents: string) => string | null,
): Promise<AgentsChangeResult> {
  const result = await changeAgentsFile(folder, change);
  refreshAgentsFile(bot.project);
  return result;
}

export interface BotSkillsState {
  /** Null while the folder is read. */
  readonly skills: readonly BotSkill[] | null;
  readonly failed: boolean;
  /** This bot's skills that the user chose for every new bot, unchanged since. */
  readonly newBotNames: ReadonlySet<string>;
  readonly reload: () => void;
}

const NO_CHOICES: readonly NewBotSkillChoice[] = [];

/** The bot's skills, read from both skill folders, and which of them new bots get. */
export function useBotSkills(bot: Bot, { folder }: BotFolders): BotSkillsState {
  const [generation, setGeneration] = useState(0);
  const [state, setState] = useState<{
    skills: readonly BotSkill[] | null;
    failed: boolean;
    newBotNames: ReadonlySet<string>;
  }>({ skills: null, failed: false, newBotNames: new Set() });
  const [choices] = useLocalStorage(NEW_BOT_SKILLS_STORAGE_KEY, NO_CHOICES, NewBotSkillChoices);
  const choicesKey = JSON.stringify(choices);

  // oxlint-disable react/exhaustive-effect-dependencies -- the folder and choices are rebuilt each render; their keys and `generation` say when to read again
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the skill folders from the server; a newer read or unmount drops the older answer
  useEffect(() => {
    let cancelled = false;
    void Promise.all([listBotSkills(folder), chosenNamesIn(folder, bot.project, choices)]).then(
      ([skills, newBotNames]) => {
        if (!cancelled) setState({ skills: skills ?? [], failed: skills === null, newBotNames });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [folder.queueKey, choicesKey, generation]);
  // oxlint-enable react/exhaustive-effect-dependencies

  return { ...state, reload: () => setGeneration((value) => value + 1) };
}
