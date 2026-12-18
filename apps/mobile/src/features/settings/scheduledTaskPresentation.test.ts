import { describe, expect, it } from "vite-plus/test";

import {
  ProjectId,
  ProviderInstanceId,
  ScheduledTaskId,
  type ScheduledTask,
} from "@t3tools/contracts";

import {
  describeSchedule,
  formatNextScheduledTaskRun,
  repeatLabel,
} from "./scheduledTaskPresentation";

describe("formatNextScheduledTaskRun", () => {
  it("names the rounded unit for a run later today", () => {
    const now = new Date(2026, 10, 3, 10, 0, 0).getTime();
    const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
    expect(formatNextScheduledTaskRun(at(59), now)).toBe("Next run in 59 minutes");
    expect(formatNextScheduledTaskRun(at(59.5), now)).toBe("Next run in 1 hour");
    expect(formatNextScheduledTaskRun(at(150), now)).toBe("Next run in 3 hours");
  });
});

const task = {
  id: ScheduledTaskId.make("task-1"),
  title: "Digest",
  prompt: "Summarize",
  enabled: true,
  schedule: { type: "fixed_time", timeOfDay: "09:00" },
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
  nextRunAt: "2026-07-07T16:00:00.000Z",
  lastRunAt: null,
  lastRunStatus: "never",
  lastRunError: null,
  runCount: 0,
} satisfies ScheduledTask;

describe("describeSchedule", () => {
  it("labels the server zone for the next run's offset", () => {
    expect(describeSchedule(task, "America/Los_Angeles")).toBe("Every day at 9:00 AM PDT");
    expect(describeSchedule({ ...task, nextRunAt: null }, "America/Los_Angeles")).toBe(
      "Every day at 9:00 AM PT",
    );
    expect(describeSchedule(task, "Etc/UTC")).toBe("Every day at 9:00 AM UTC");
    expect(describeSchedule(task, undefined)).toBe("Every day at 9:00 AM");
  });

  it("describes webhook and interval schedules", () => {
    expect(
      describeSchedule({ ...task, schedule: { type: "webhook", signature: null } }, "UTC"),
    ).toBe("On webhook");
    expect(
      describeSchedule({ ...task, schedule: { type: "interval", everyMs: 7 * 86_400_000 } }, "UTC"),
    ).toBe("Every week");
  });
});

describe("repeatLabel", () => {
  it("collapses full and working weeks and orders days Monday first", () => {
    expect(repeatLabel([0, 1, 2, 3, 4, 5, 6])).toBe("Every day");
    expect(repeatLabel([5, 4, 3, 2, 1])).toBe("Weekdays");
    expect(repeatLabel([6, 0, 2], undefined, "en-US")).toBe("Tue, Sat, Sun");
    expect(repeatLabel([])).toBe("Choose days");
  });
});
