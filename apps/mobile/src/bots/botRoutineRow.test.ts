import {
  ProjectId,
  ProviderInstanceId,
  ScheduledTaskId,
  type ScheduledTask,
} from "@t3tools/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { botRoutineRow } from "./botRoutineRow";

const task = {
  id: ScheduledTaskId.make("task-1"),
  title: "Morning digest",
  prompt: "Summarize the inbox",
  enabled: true,
  schedule: { type: "interval", everyMs: 3_600_000 },
  projectId: ProjectId.make("project"),
  threadId: null,
  workspaceStrategy: { type: "root" },
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  createdBy: "user",
  creationSource: "mobile",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  nextRunAt: "2026-12-07T12:30:00.000Z",
  lastRunAt: null,
  lastRunStatus: "never",
  lastRunError: null,
  runCount: 0,
} satisfies ScheduledTask;

describe("botRoutineRow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T12:00:00.000Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("maps an interval routine that never ran", () => {
    expect(botRoutineRow(task, undefined)).toEqual({
      key: "task-1",
      name: "Morning digest",
      enabled: true,
      schedule: "Every hour",
      nextRun: "Next run in 30 minutes",
      canRunNow: true,
      status: "never",
    });
  });

  it("takes the name from the [Routine: X] prefix", () => {
    const row = botRoutineRow({ ...task, prompt: "[Routine: Inbox sweep] Do it" }, undefined);
    expect(row.name).toBe("Inbox sweep");
  });

  it("has no next run when paused or when none is scheduled", () => {
    expect(botRoutineRow({ ...task, enabled: false }, undefined)).toMatchObject({
      enabled: false,
      nextRun: null,
    });
    expect(botRoutineRow({ ...task, nextRunAt: null }, undefined).nextRun).toBeNull();
  });

  it("cannot run a webhook routine now", () => {
    const row = botRoutineRow(
      { ...task, schedule: { type: "webhook", signature: null }, nextRunAt: null },
      undefined,
    );
    expect(row.canRunNow).toBe(false);
    expect(row.schedule).toBe("On webhook");
  });

  it("cannot run a routine that is already running", () => {
    const row = botRoutineRow({ ...task, lastRunStatus: "running" }, undefined);
    expect(row.canRunNow).toBe(false);
    expect(row.status).toBe("running");
  });

  it("maps finished run statuses", () => {
    expect(botRoutineRow({ ...task, lastRunStatus: "succeeded" }, undefined).status).toBe(
      "succeeded",
    );
    expect(botRoutineRow({ ...task, lastRunStatus: "failed" }, undefined).status).toBe("failed");
  });

  it("describes a fixed-time routine with the server zone", () => {
    const fixed = { type: "fixed_time", timeOfDay: "09:00" } as const;
    expect(botRoutineRow({ ...task, schedule: fixed }, "UTC").schedule).toBe(
      "Every day at 9:00 AM UTC",
    );
    expect(botRoutineRow({ ...task, schedule: fixed }, undefined).schedule).toBe(
      "Every day at 9:00 AM",
    );
  });

  it("labels an IANA server zone by its abbreviation at the next run", () => {
    const fixed = { type: "fixed_time", timeOfDay: "09:00" } as const;
    expect(botRoutineRow({ ...task, schedule: fixed }, "America/Los_Angeles").schedule).toBe(
      "Every day at 9:00 AM PST",
    );
  });

  it("names the weekdays of a fixed-time routine like Settings", () => {
    const weekdays = { type: "fixed_time", timeOfDay: "17:30", weekdays: [1, 2, 3, 4, 5] } as const;
    expect(botRoutineRow({ ...task, schedule: weekdays }, undefined).schedule).toBe(
      "Weekdays at 5:30 PM",
    );
    const some = { type: "fixed_time", timeOfDay: "08:00", weekdays: [0, 1, 3] } as const;
    expect(botRoutineRow({ ...task, schedule: some }, undefined, "en-US").schedule).toBe(
      "Mon, Wed, Sun at 8:00 AM",
    );
  });

  it("describes intervals through the shared formatter", () => {
    expect(
      botRoutineRow({ ...task, schedule: { type: "interval", everyMs: 90 * 60_000 } }, undefined)
        .schedule,
    ).toBe("Every 1 hour 30 minutes");
    expect(
      botRoutineRow({ ...task, schedule: { type: "interval", everyMs: 86_400_000 } }, undefined)
        .schedule,
    ).toBe("Every day");
  });

  it("describes a one-time routine and its next run", () => {
    const previousZone = process.env.TZ;
    process.env.TZ = "UTC";
    try {
      const runAt = "2026-12-09T15:00:00.000Z";
      const row = botRoutineRow(
        { ...task, schedule: { type: "once", runAt }, nextRunAt: runAt },
        undefined,
      );
      expect(row.schedule).toBe("Once, Dec 9, 2026 at 3:00 PM");
      expect(row.nextRun).toBe("Next run next Wednesday at 3:00 PM");
    } finally {
      if (previousZone === undefined) delete process.env.TZ;
      else process.env.TZ = previousZone;
    }
  });
});
