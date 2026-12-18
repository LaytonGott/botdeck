import { useAtom } from "@effect/atom-react";
import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react";

import { m } from "~/i18n/messages";
import { newMessageId, newThreadId } from "~/lib/utils";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import type { Bot } from "../botRoster";
import { useOpenBot } from "../screen/useSelectedBot";
import { readOwnerName } from "../newBot/ownerName";
import { startChatMessage, buildStartBotChatInput, startBotChatOnce } from "./startBotChat";
import { useBotModel } from "./useBotModel";

const startState = Atom.family((_projectKey: string) =>
  Atom.make<{ starting: boolean; error: string | null }>({ starting: false, error: null }),
);

export function useStartBotChat(bot: Bot): {
  readonly missingModel: boolean;
  readonly starting: boolean;
  readonly error: string | null;
  start(): Promise<void>;
} {
  const key = scopedProjectKey(bot.ref);
  const [state, setState] = useAtom(startState(key));
  const gt = useGT();
  const openBot = useOpenBot();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const model = useBotModel(bot);

  async function start() {
    if (!model || bot.chat !== null || bot.chatLookup !== "resolved") return;
    await startBotChatOnce(key, async () => {
      setState({ starting: true, error: null });
      const threadId = newThreadId();
      const result = await startTurn(
        buildStartBotChatInput(
          bot,
          model,
          {
            threadId,
            messageId: newMessageId(),
            createdAt: new Date().toISOString(),
          },
          startChatMessage(readOwnerName()),
        ),
      );
      if (result._tag === "Failure") {
        const message = isAtomCommandInterrupted(result)
          ? gt`Starting the chat was interrupted.`
          : (errorDisplayMessage(squashAtomCommandFailure(result), m) ?? gt`Could not start chat.`);
        setState({ starting: false, error: message });
        return { ok: false, message };
      }
      setState({ starting: false, error: null });
      openBot(bot.ref);
      return { ok: true, chatRef: { environmentId: bot.ref.environmentId, threadId } };
    });
  }

  return {
    missingModel: model === null,
    starting: state.starting,
    error: model ? state.error : gt`This bot has no model. Edit the bot and pick one.`,
    start,
  };
}
