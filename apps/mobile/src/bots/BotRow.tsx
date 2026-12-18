import { resolveBotAvatar } from "@t3tools/client-runtime/bots/avatar";
import type { NeedsYouReason } from "@t3tools/client-runtime/bots/needs-you";
import type { Bot } from "@t3tools/client-runtime/bots/roster";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { StatusPill, type StatusTone } from "../components/StatusPill";
import { SymbolView } from "../components/ui/AppSymbol";
import { AppText as Text } from "../components/ui/AppText";
import { Menu } from "../components/ui/Menu";
import { PaneListItem } from "../components/ui/PaneListItem";
import { BotAvatar } from "./BotAvatar";
import { botRowModel } from "./botRowModel";
import type { BotPreview } from "./useBotPreviews";

const ROUTINES_ACTION = "routines";

function useNeedsYouTone(reason: NeedsYouReason | null): StatusTone | null {
  const gt = useGT();
  switch (reason) {
    case "approval":
      return {
        label: gt({ context: "badge, a bot waits for the user to approve a request" })`Approve`,
        pillClassName: "bg-adaptive-amber-500-a12-a16",
        textClassName: "text-adaptive-amber-700-300",
      };
    case "question":
      return {
        label: gt({ context: "badge, a bot waits for the user to answer a question" })`Question`,
        pillClassName: "bg-adaptive-sky-500-a12-a16",
        textClassName: "text-adaptive-sky-700-300",
      };
    case "mention":
      return {
        label: gt({ context: "badge, a bot mentioned the user in its chat" })`@you`,
        pillClassName: "bg-adaptive-violet-500-a12-a16",
        textClassName: "text-adaptive-violet-700-300",
      };
    case null:
      return null;
  }
}

export function BotRow(props: {
  readonly bot: Bot;
  readonly preview?: BotPreview;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly onOpenRoutines: () => void;
}): React.ReactElement {
  const gt = useGT();
  const model = botRowModel(props.bot, props.preview);
  const avatar = resolveBotAvatar(props.bot.manifest);
  const tone = useNeedsYouTone(model.needsYou);
  const previewText = props.preview?.text ?? "";
  const line =
    !model.hasChat || previewText === ""
      ? model.secondary
      : props.preview?.fromUser
        ? gt({ context: "chat preview, the latest message is the user's" })`You: ${{
            text: previewText,
          }}`
        : previewText;
  // Without a chat the row is not pressable; the note says why. Only a finished lookup means none.
  const chatNote = model.hasChat
    ? null
    : props.bot.chatLookup === "resolved"
      ? gt`No chat yet. Start it on desktop.`
      : props.bot.chatLookup === "pending"
        ? gt({ context: "a bot's chat is still being looked up" })`Looking for its chat…`
        : gt`Couldn't load its chat.`;
  const content = (
    <View className="flex-row items-center gap-3">
      <View accessible={model.working} accessibilityLabel={model.working ? gt`Working` : undefined}>
        <BotAvatar shape={avatar.shape} color={avatar.color} size={40} working={model.working} />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <Text
            className="min-w-0 shrink text-base font-t3-medium text-foreground"
            numberOfLines={1}
          >
            {model.name}
          </Text>
          <View className="flex-1" />
          {tone ? <StatusPill {...tone} size="compact" /> : null}
        </View>
        <Text className="text-sm text-foreground-muted" numberOfLines={1}>
          {line}
        </Text>
        {chatNote ? (
          <Text className="text-xs text-foreground-tertiary" numberOfLines={1}>
            {chatNote}
          </Text>
        ) : null}
      </View>
    </View>
  );
  return (
    <View className="flex-row items-center gap-1">
      <View className="min-w-0 flex-1">
        {model.hasChat ? (
          <PaneListItem selected={props.selected} onPress={props.onPress}>
            {content}
          </PaneListItem>
        ) : (
          <View className="mt-1 min-h-12 justify-center rounded-xl px-3 py-2 opacity-70">
            {content}
          </View>
        )}
      </View>
      <Menu
        title={model.name}
        actions={[{ id: ROUTINES_ACTION, title: gt`Routines`, image: "clock" }]}
        onPressAction={({ nativeEvent }) => {
          if (nativeEvent.event === ROUTINES_ACTION) props.onOpenRoutines();
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`More for ${{ name: model.name }}`}
          hitSlop={6}
          className="mt-1 h-9 w-9 items-center justify-center rounded-full active:bg-subtle"
        >
          <SymbolView name="ellipsis" size={16} tintColorClassName="accent-icon-muted" />
        </Pressable>
      </Menu>
    </View>
  );
}
