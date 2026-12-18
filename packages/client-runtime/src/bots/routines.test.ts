import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { enabledRoutineCount, routineName } from "./routines.ts";

describe("routineName", () => {
  const title = "Scheduled digest";

  it.each([
    ["[Routine: Morning digest]\nSummarize the [reports].", "Morning digest"],
    ["Summarize the reports.", title],
    ["[Routine:] Summarize the reports.", title],
    ["[Routine:   ] Summarize the reports.", title],
    ["[Routine: \t Morning  digest  ]", "Morning  digest"],
    ["Summarize the reports.\n[Routine: Morning digest]", title],
    [" [Routine: Morning digest]", title],
  ])("reads the routine name from %j", (prompt, expected) => {
    expect(routineName({ prompt, title })).toBe(expected);
  });
});

describe("enabledRoutineCount", () => {
  it("counts enabled tasks bound to the bot chat", () => {
    const threadId = ThreadId.make("bot-chat");
    const tasks = [
      { threadId, enabled: true },
      { threadId, enabled: true },
      { threadId, enabled: false },
      { threadId: ThreadId.make("other-chat"), enabled: true },
      { threadId: null, enabled: true },
    ];

    expect(enabledRoutineCount(tasks, threadId)).toBe(2);
    expect(enabledRoutineCount(tasks, null)).toBe(0);
  });
});
