import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { makeBot } from "../testing/fixtures";
import { useBots } from "../useBots";
import { RoomRunnerHost, subscribeRoomRunEvents } from "./RoomRunnerHost";
import { askRoomMember, type RoomTurnResult } from "./roomTurn";
import type { RoomsFile } from "./roomTypes";
import { useRoomRunner, useRunningRoomKeys } from "./useRoomRunner";
import { roomFiles, useRooms } from "./useRooms";

vi.mock("../useBots", () => ({ useBots: vi.fn() }));
vi.mock("./useRooms", () => ({ roomFiles: { update: vi.fn() }, useRooms: vi.fn() }));
vi.mock("./roomTurn", () => ({ askRoomMember: vi.fn(), createRoomTurnDeps: vi.fn() }));

function Composer() {
  const { send } = useRoomRunner("key");
  return (
    <button type="button" onClick={() => send("hello")}>
      Send
    </button>
  );
}
function Activity() {
  return <output>{String(useRunningRoomKeys().has("key"))}</output>;
}
it("keeps app-level activity and persists the reply after the sending view unmounts", async () => {
  const bot = makeBot();
  const room = {
    id: "r",
    name: "Planning",
    members: [bot.manifest],
    messages: [],
    lastSeen: {},
    memberThreads: {},
    needsYou: false,
    createdAt: "now",
  };
  let file: RoomsFile = { version: 1, rooms: [room] };
  vi.mocked(roomFiles.update).mockImplementation(async (_, __, change) => (file = change(file)));
  vi.mocked(useBots).mockReturnValue({ bots: [bot], isPending: false, hasFailedReads: false });
  vi.mocked(useRooms).mockReturnValue({
    rooms: [{ key: "key", room, host: bot.ref, hostCwd: "/bots" }],
    isPending: false,
    createRoom: vi.fn(),
    deleteRoom: vi.fn(),
    updateRoom: vi.fn(),
    refresh: vi.fn(),
  });
  const answer = Promise.withResolvers<RoomTurnResult>();
  vi.mocked(askRoomMember).mockReturnValue(answer.promise);
  await using screen = await render(
    <>
      <RoomRunnerHost />
      <Activity />
      <Composer />
    </>,
  );
  const done = Promise.withResolvers<void>();
  const unsubscribe = subscribeRoomRunEvents(({ event }) => {
    if (event.type === "done") done.resolve();
  });
  try {
    await screen.getByRole("button").click();
    await expect.element(screen.getByRole("status")).toHaveTextContent("true");
    await screen.rerender(
      <>
        <RoomRunnerHost />
        <Activity />
      </>,
    );
    answer.resolve({ kind: "reply", text: "still here" });
    await done.promise;
    await expect.element(screen.getByRole("status")).toHaveTextContent("false");
    expect(file.rooms[0]?.messages.map((m) => m.text)).toEqual(["hello", "still here"]);
  } finally {
    unsubscribe();
  }
});
