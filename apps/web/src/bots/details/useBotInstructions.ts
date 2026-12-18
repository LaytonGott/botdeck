import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";

import type { Bot } from "../botRoster";
import { rulesFromAgentsFile } from "../newBot/editBot";

/** The bot's instructions, one per line, from its AGENTS.md; null while the file is read. */
export function useBotInstructions(bot: Bot): { rules: string[] | null; error: unknown } {
  const agents = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId: bot.project.environmentId,
      input: { cwd: bot.project.workspaceRoot, relativePath: "AGENTS.md", allowMissing: true },
    }),
  );
  const rules =
    agents.data && !agents.isPending
      ? rulesFromAgentsFile(agents.data.exists === false ? null : agents.data.contents)
          .split("\n")
          .filter((line) => line.trim())
      : null;
  return { rules, error: agents.error };
}
