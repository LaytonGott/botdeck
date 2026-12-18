import { createFileRoute } from "@tanstack/react-router";

import { BotChatPane } from "../bots/chat/BotChatPane";

export const Route = createFileRoute("/_chat/bots/$environmentId/$projectId")({
  component: BotChatPane,
});
