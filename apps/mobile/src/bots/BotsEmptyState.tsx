import { useGT } from "gt-react-native";
import { View } from "react-native";

import { EmptyState } from "../components/ui/EmptyState";

export function BotsEmptyState(): React.ReactElement {
  const gt = useGT();
  return (
    <View className="flex-1 items-center justify-center bg-screen">
      <EmptyState
        variant="plain"
        title={gt`No bots yet`}
        detail={gt`Open BotDeck on your computer. It sets up your Main bot, and your bots show up here.`}
      />
    </View>
  );
}
