import { joinDiffFilePath } from "~/diffFileActions";
import { T, useGT } from "gt-react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { BotFileAction } from "../chat/BotFileAction";

import { BotAvatar } from "../avatar/BotAvatar";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { useBots } from "../useBots";
import { useBotMemory } from "./useBotMemory";

const MEMORY_FILE = "MEMORY.md";

export function BotMemoryDialog(): React.ReactElement | null {
  const gt = useGT();
  const memoryBot = useBotsScreenStore((state) => state.memoryBot);
  const closeMemory = useBotsScreenStore((state) => state.closeMemory);
  const { bots } = useBots();
  const bot = memoryBot
    ? (bots.find(
        (entry) =>
          entry.ref.environmentId === memoryBot.environmentId &&
          entry.ref.projectId === memoryBot.projectId,
      ) ?? null)
    : null;
  const memory = useBotMemory(memoryBot);
  const text = memory.text?.replace(
    /^(?:[ \t]*\r?\n)*(?: {0,3}#{1,6}[ \t]+Memory(?:[ \t]+#+)?[ \t]*(?:\r?\n|$)(?:[ \t]*\r?\n)*)?/i,
    "",
  );

  return (
    <Dialog
      open={memoryBot !== null}
      onOpenChange={(open) => {
        if (!open) closeMemory();
      }}
    >
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <div className="flex min-w-0 items-center gap-3">
            {bot ? <BotAvatar bot={bot} size="md" /> : null}
            <div className="min-w-0 space-y-0.5">
              <DialogTitle>
                {bot ? gt`${{ name: bot.manifest.name }}'s memory` : <T>Memory</T>}
              </DialogTitle>
              <DialogDescription>
                <T>What the bot has noted down so far. Read only.</T>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <DialogPanel>
          {memory.isPending ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner />
              <T>Loading…</T>
            </p>
          ) : memory.error ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              <T>Could not read what the bot remembers</T>
            </p>
          ) : !text?.trim() ? (
            <div className={BOTS_THEME.card}>
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                <T>No memory recorded yet</T>
              </p>
            </div>
          ) : (
            <div data-testid="bot-memory-text" className={BOTS_THEME.card}>
              <div className="min-w-0 px-4 py-3">
                <ChatMarkdown
                  text={text}
                  cwd={bot?.project.workspaceRoot}
                  environmentId={memoryBot?.environmentId}
                />
              </div>
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          {bot ? (
            <div className="min-w-0 [&_button]:h-8 [&_button]:px-2.5 [&_button]:text-base sm:[&_button]:h-7 sm:[&_button]:text-sm">
              <BotFileAction
                environmentId={bot.ref.environmentId}
                path={joinDiffFilePath(bot.project.workspaceRoot, MEMORY_FILE)}
              >
                {(open) =>
                  open ? (
                    <Button variant="outline" size="sm" onClick={open}>
                      <T>Open file</T>
                    </Button>
                  ) : null
                }
              </BotFileAction>
            </div>
          ) : null}
          <Button size="sm" onClick={closeMemory}>
            <T>Close</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
