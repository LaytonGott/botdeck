import { part, plural, T, useGT } from "gt-react";

import type { Bot } from "../botRoster";
import { useBotMemory } from "../newBot/useBotMemory";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import type { BotEditView } from "./BotEditRows";
import { PageRow, PageSection } from "./BotPageParts";
import { ReferencesCard } from "./knowledge/ReferencesCard";
import { RulesCard } from "./knowledge/RulesCard";
import { SkillsCard } from "./knowledge/SkillsCard";
import type { BotFolders } from "./knowledge/useBotKnowledge";

/** Memory notes: the non-empty lines that are not headings or HTML comments. */
export function memoryNoteCount(text: string | null): number {
  return (text ?? "")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .split(/\r?\n/)
    .filter((line) => line.trim() && !/^\s*#/.test(line)).length;
}

/**
 * What the bot knows: its skills, rules and references, then one card that opens its
 * instructions and what it remembers.
 */
export function BotKnowledgeTab({
  bot,
  folders,
  onEdit,
  onOpenSkill,
}: {
  bot: Bot;
  folders: BotFolders;
  onEdit: (view: BotEditView) => void;
  onOpenSkill: (name: string) => void;
}): React.ReactElement {
  const gt = useGT();
  const memory = useBotMemory(bot.ref);
  const notes = memoryNoteCount(memory.text);
  return (
    <div className="flex min-w-0 flex-col">
      <SkillsCard bot={bot} folders={folders} onOpenSkill={onOpenSkill} />
      <RulesCard bot={bot} folders={folders} onEditAll={() => onEdit("rules")} />
      <ReferencesCard bot={bot} folders={folders} />
      <PageSection name={gt`Instructions and memory`} testId="bot-instructions-memory-card">
        <PageRow
          testId="bot-row-instructions"
          label={<T>Instructions</T>}
          onOpen={() => onEdit("description")}
        />
        <PageRow
          testId="bot-row-memory"
          label={<T context="what a bot remembers">Memory</T>}
          value={
            memory.isPending
              ? null
              : memory.error
                ? gt`Unavailable`
                : notes === 0
                  ? gt`Nothing yet`
                  : gt`${plural(
                      { count: notes },
                      {
                        one: part`${{ count: notes }} note`,
                        other: part`${{ count: notes }} notes`,
                      },
                    )}`
          }
          onOpen={() => useBotsScreenStore.getState().openMemory(bot.ref)}
        />
      </PageSection>
    </div>
  );
}
