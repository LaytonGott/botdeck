import { useEffect, useState } from "react";
import { useShownBotChat } from "../shownBotChat";
import { OpenPost, type Selection } from "./xDraft/postScope";
import { XPostThread } from "./xDraft/XPostThread";
import { XDraftQueue } from "./xDraft/XDraftQueue";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { xDraftFileQuery } from "./xDraft/XDraftCard";
import { useXWriterConfig, XWRITER_FILE } from "./xDraft/xWriterConfig";
import type { ScopedThreadRef } from "@t3tools/contracts";

import { ThreadVisitWatermark } from "~/components/chat/ThreadVisitWatermark";

import type { Bot } from "../botRoster";
import { BOTS_THEME } from "../screen/botsTheme";
import { BotChatHeader } from "./BotChatHeader";
import { BotChatTranscript } from "./BotChatTranscript";
import { BotComposer } from "./BotComposer";
import { BotPendingCards } from "./BotPendingCards";

/** The bot's chat: a floating header over the transcript, the composer at the bottom. */
export function BotChatSurface({
  bot,
  chatRef,
}: {
  bot: Bot;
  chatRef: ScopedThreadRef;
}): React.ReactElement {
  const [post, setPost] = useState<Selection | null>(null);
  const config = useXWriterConfig(bot);
  const { environmentId } = bot.ref;
  const { workspaceRoot } = bot.project;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The writer config can be added outside the app while the chat is closed.
  useEffect(() => {
    appAtomRegistry.refresh(xDraftFileQuery(environmentId, workspaceRoot, XWRITER_FILE));
  }, [environmentId, workspaceRoot]);
  const writer = config !== null;
  useShownBotChat(writer && post ? null : chatRef);
  return (
    <div className={BOTS_THEME.chatSurface}>
      <OpenPost.Provider value={config && { open: setPost, config }}>
        <div className="absolute inset-x-0 top-0 z-10">
          <BotChatHeader
            bot={bot}
            reserveNativeControls
            actions={
              writer && !post ? (
                <XDraftQueue key={chatRef.threadId} bot={bot} chatRef={chatRef} />
              ) : null
            }
          />
        </div>
        {writer && post ? (
          <XPostThread bot={bot} post={post} back={() => setPost(null)} />
        ) : (
          <>
            <ThreadVisitWatermark threadRef={chatRef} />
            <BotChatTranscript
              bot={bot}
              chatRef={chatRef}
              footer={<BotPendingCards bot={bot} chatRef={chatRef} />}
            />
            <BotComposer bot={bot} chatRef={chatRef} />
          </>
        )}
      </OpenPost.Provider>
    </div>
  );
}
