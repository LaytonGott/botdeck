import type { ScheduledTaskSchedule } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { scheduleLabel } from "~/components/settings/scheduledTasksSettings.logic";
import { formatTimeOfDay } from "~/timestampFormat";

import { routineScheduleCompactLabel, routineScheduleLabel } from "./routineSchedule";

const MINUTE = 60_000;

function every(minutes: number): ScheduledTaskSchedule {
  return { type: "interval", everyMs: minutes * MINUTE };
}

function at(timeOfDay: string, weekdays?: Array<number>): ScheduledTaskSchedule {
  return weekdays === undefined
    ? { type: "fixed_time", timeOfDay }
    : { type: "fixed_time", timeOfDay, weekdays };
}

describe("routineScheduleLabel", () => {
  it.each([
    [10080, "Every week"],
    [20160, "Every 2 weeks"],
    [1440, "Every day"],
    [4320, "Every 3 days"],
    [60, "Every hour"],
    [120, "Every 2 hours"],
    [90, "Every 90 min"],
  ])("reads an interval of %i minutes as %s", (minutes, label) => {
    expect(routineScheduleLabel(every(minutes), "12-hour")).toBe(label);
  });

  it("keeps T3's wording for sub-minute intervals, one-off runs and webhooks", () => {
    const schedules: Array<ScheduledTaskSchedule> = [
      { type: "interval", everyMs: 30_000 },
      { type: "once", runAt: "2026-12-05T08:00:00.000Z" },
      { type: "webhook", signature: null },
    ];
    for (const schedule of schedules) {
      expect(routineScheduleLabel(schedule, "12-hour")).toBe(scheduleLabel(schedule, "12-hour"));
    }
  });

  it("reads Monday to Friday as every weekday in the user's time format", () => {
    // ICU may put a narrow no-break space before AM.
    expect(routineScheduleLabel(at("08:00", [5, 4, 3, 2, 1]), "12-hour")).toMatch(
      /^Every weekday at 8:00\sAM$/,
    );
    expect(routineScheduleLabel(at("08:00", [1, 2, 3, 4, 5]), "24-hour")).toBe(
      "Every weekday at 08:00",
    );
  });

  it("reads all or no weekdays as every day, and other days by name", () => {
    const time = formatTimeOfDay("08:00", "12-hour");
    expect(routineScheduleLabel(at("08:00"), "12-hour")).toBe(`Every day at ${time}`);
    expect(routineScheduleLabel(at("08:00", [0, 1, 2, 3, 4, 5, 6]), "12-hour")).toBe(
      `Every day at ${time}`,
    );
    expect(
      routineScheduleLabel(at("08:00", [3, 1, 1]), "12-hour", undefined, null, undefined, "en-US"),
    ).toBe(`Every Mon, Wed at ${time}`);
  });

  it("adds the server's time zone to calendar schedules the way T3 does", () => {
    expect(routineScheduleLabel(at("08:00", [1, 2, 3, 4, 5]), "24-hour", "Etc/UTC")).toBe(
      "Every weekday at 08:00 UTC",
    );
    expect(routineScheduleLabel(every(10080), "24-hour", "Etc/UTC")).toBe("Every week");
  });
});

describe("routineScheduleCompactLabel", () => {
  it.each([
    [10080, "Weekly"],
    [20160, "Every 2 weeks"],
    [1440, "Daily"],
    [4320, "Every 3 days"],
    [60, "Hourly"],
    [120, "Every 2 hours"],
    [90, "Every 90 min"],
  ])("reads an interval of %i minutes as %s", (minutes, label) => {
    expect(routineScheduleCompactLabel(every(minutes), "12-hour")).toBe(label);
  });

  it("reads Monday to Friday as Weekdays, dropping on-the-hour minutes in 12-hour time", () => {
    expect(routineScheduleCompactLabel(at("08:00", [5, 4, 3, 2, 1]), "12-hour")).toMatch(
      /^Weekdays 8\sAM$/,
    );
    expect(routineScheduleCompactLabel(at("08:30", [1, 2, 3, 4, 5]), "12-hour")).toMatch(
      /^Weekdays 8:30\sAM$/,
    );
    // 24-hour time keeps its minutes: "08" alone would not read as a time.
    expect(routineScheduleCompactLabel(at("08:00", [1, 2, 3, 4, 5]), "24-hour")).toBe(
      "Weekdays 08:00",
    );
  });

  it("reads all or no weekdays as Daily, and other days by name", () => {
    expect(routineScheduleCompactLabel(at("21:00"), "12-hour")).toMatch(/^Daily 9\sPM$/);
    expect(routineScheduleCompactLabel(at("21:00", [0, 1, 2, 3, 4, 5, 6]), "24-hour")).toBe(
      "Daily 21:00",
    );
    expect(
      routineScheduleCompactLabel(
        at("17:00", [5, 3, 3]),
        "12-hour",
        undefined,
        null,
        undefined,
        "en-US",
      ),
    ).toMatch(/^Wed, Fri 5\sPM$/);
  });

  it("leaves out the time zone the full label carries", () => {
    expect(routineScheduleCompactLabel(at("08:00", [1, 2, 3, 4, 5]), "24-hour", "Etc/UTC")).toBe(
      "Weekdays 08:00",
    );
  });

  it("keeps the full wording for one-off runs and webhooks", () => {
    const schedules: Array<ScheduledTaskSchedule> = [
      { type: "once", runAt: "2026-12-05T08:00:00.000Z" },
      { type: "webhook", signature: null },
    ];
    for (const schedule of schedules) {
      expect(routineScheduleCompactLabel(schedule, "12-hour")).toBe(
        routineScheduleLabel(schedule, "12-hour"),
      );
    }
  });
});
