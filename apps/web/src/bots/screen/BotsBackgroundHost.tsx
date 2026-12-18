import { RoundNotifications } from "../chat/xDraft/XDraftQueue";
import { useBots } from "../useBots";
import { RoomRunnerHost } from "../rooms/RoomRunnerHost";

export function BotsBackgroundHost(): React.ReactElement | null {
  const { bots } = useBots();
  return (
    <>
      <RoomRunnerHost />
      {bots.map((bot) => (
        <RoundNotifications bot={bot} key={JSON.stringify(bot.ref)} />
      ))}
    </>
  );
}
