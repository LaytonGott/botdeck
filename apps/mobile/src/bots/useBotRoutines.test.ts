import { EnvironmentId, ThreadId, type ScheduledTask } from "@t3tools/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const query = vi.hoisted(() => ({
  current: {
    data: null as { tasks: ReadonlyArray<unknown>; timeZone?: string } | null,
    failure: null as unknown,
    isPending: false,
  },
}));

vi.mock("../state/query", () => ({ useEnvironmentQuery: () => query.current }));
vi.mock("../state/server", () => ({
  serverEnvironment: { scheduledTasksLive: () => null },
}));

import { useBotRoutines } from "./useBotRoutines";

const environmentId = EnvironmentId.make("env");
const chat = ThreadId.make("chat");
const taskFor = (id: string, threadId: ThreadId | null) => ({ id, threadId }) as ScheduledTask;

describe("useBotRoutines", () => {
  beforeEach(() => {
    query.current = { data: null, failure: null, isPending: false };
  });

  it("keeps only the routines bound to the bot chat and passes the zone through", () => {
    query.current = {
      data: {
        tasks: [taskFor("a", chat), taskFor("b", ThreadId.make("other")), taskFor("c", null)],
        timeZone: "Europe/Berlin",
      },
      failure: null,
      isPending: false,
    };
    const result = useBotRoutines(environmentId, chat);
    expect(result.tasks.map((task) => task.id)).toEqual(["a"]);
    expect(result.timeZone).toBe("Europe/Berlin");
  });

  it("has no routines without a chat or before the environment answers", () => {
    query.current = { data: { tasks: [taskFor("a", chat)] }, failure: null, isPending: false };
    expect(useBotRoutines(environmentId, null).tasks).toEqual([]);
    query.current = { data: null, failure: null, isPending: true };
    expect(useBotRoutines(environmentId, chat)).toMatchObject({ tasks: [], isPending: true });
  });

  it("reports the query failure", () => {
    const failure = new Error("down");
    query.current = { data: null, failure, isPending: false };
    expect(useBotRoutines(environmentId, chat).error).toBe(failure);
  });
});
