import { T, useGT } from "gt-react";
import { CheckIcon, CopyIcon, FolderOpenIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { MiddleTruncate } from "~/components/ui/middle-truncate";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { cn } from "~/lib/utils";
import { shellEnvironment } from "~/state/shell";
import { useAtomCommand } from "~/state/use-atom-command";

import type { Bot } from "../botRoster";
import { BOTS_THEME } from "../screen/botsTheme";
import { BotSection } from "./BotSection";
import { BotUsageCard } from "./BotUsageCard";
import type { BotEnvironment, EnvironmentPage } from "./environment/botEnvironment";
import { EnvironmentCard, EnvironmentDeveloperRows } from "./environment/EnvironmentCard";
import { EnvironmentPageShell } from "./environment/EnvironmentList";

const FOCUSABLE_TEXT =
  "min-w-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/**
 * What a bot rarely needs, set aside behind Settings' Advanced row: usage, the files in its
 * folder, and developer details.
 */
export function BotAdvancedPage({
  bot,
  environment,
  githubSkillCount,
  onOpenPage,
  onBack,
}: {
  bot: Bot;
  environment: BotEnvironment | null;
  /** Skills added from GitHub, or null while `.bot/skills.json` is read. */
  githubSkillCount: number | null;
  onOpenPage: (page: EnvironmentPage) => void;
  onBack: () => void;
}): React.ReactElement {
  const gt = useGT();
  return (
    <EnvironmentPageShell title={gt`Advanced`} onBack={onBack}>
      <div className="flex min-w-0 flex-col gap-5">
        <BotUsageCard bot={bot} />
        <EnvironmentCard
          environment={environment}
          githubSkillCount={githubSkillCount}
          onOpen={onOpenPage}
        />
        <DeveloperSection bot={bot} environment={environment} onOpenPage={onOpenPage} />
      </div>
    </EnvironmentPageShell>
  );
}

function DeveloperSection({
  bot,
  environment,
  onOpenPage,
}: {
  bot: Bot;
  environment: BotEnvironment | null;
  onOpenPage: (page: EnvironmentPage) => void;
}) {
  const gt = useGT();
  const { handle } = bot.manifest;
  const folder = bot.project.workspaceRoot;
  const handleCopy = useCopyToClipboard();
  const folderCopy = useCopyToClipboard();
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, "open bot folder");
  // Read at render, not module load, so the button follows the bridge the page has now.
  const canOpenFolder = typeof window !== "undefined" && window.desktopBridge !== undefined;

  return (
    <BotSection label={<T>Developer</T>} testId="bot-developer-card" className="px-4 py-1">
      <div className={cn(BOTS_THEME.cardRow, "py-2")}>
        <span className="shrink-0">
          <T>Handle</T>
        </span>
        <div className="flex min-w-0 items-center gap-1">
          <span
            data-testid="bot-advanced-handle"
            className="min-w-0 truncate font-mono text-xs text-muted-foreground"
          >
            @{handle}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={gt`Copy handle`}
            className="shrink-0"
            onClick={() => handleCopy.copyToClipboard(`@${handle}`, undefined)}
          >
            {handleCopy.isCopied ? <CheckIcon /> : <CopyIcon />}
          </Button>
        </div>
      </div>
      <div className={cn(BOTS_THEME.cardRow, "py-2")}>
        <span className="shrink-0">
          <T>Folder</T>
        </span>
        <div className="flex min-w-0 items-center gap-1">
          <SharedTooltipTrigger
            label={<span className="break-all">{folder}</span>}
            render={
              <span
                tabIndex={0}
                data-testid="bot-advanced-folder"
                className={cn(FOCUSABLE_TEXT, "flex font-mono text-xs text-muted-foreground")}
              />
            }
          >
            <MiddleTruncate value={folder} showTitle={false} />
          </SharedTooltipTrigger>
          {canOpenFolder ? (
            <SharedTooltipTrigger
              label={gt`Open folder`}
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={gt`Open folder`}
                  className="shrink-0"
                  onClick={() =>
                    void openInEditor({
                      environmentId: bot.project.environmentId,
                      input: { cwd: folder, editor: "file-manager" },
                    })
                  }
                />
              }
            >
              <FolderOpenIcon />
            </SharedTooltipTrigger>
          ) : null}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={gt`Copy folder path`}
            className="shrink-0"
            onClick={() => folderCopy.copyToClipboard(folder, undefined)}
          >
            {folderCopy.isCopied ? <CheckIcon /> : <CopyIcon />}
          </Button>
        </div>
      </div>
      <EnvironmentDeveloperRows environment={environment} onOpen={onOpenPage} />
    </BotSection>
  );
}
