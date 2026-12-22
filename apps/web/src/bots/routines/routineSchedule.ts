import type { ScheduledTaskSchedule } from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { scheduleTimeZoneLabel } from "@t3tools/client-runtime/scheduled-task-time-zone";
import { msg, part, plural } from "gt-react";

import {
  scheduleLabel,
  weekdayShortLabel,
} from "~/components/settings/scheduledTasksSettings.logic";
import { getActiveLocale, m, type MessageResolver } from "~/i18n/messages";
import { formatTimeOfDay } from "~/timestampFormat";

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

/** A routine's schedule in plain words: "Every week", "Every weekday at 8:00 AM". */
export function routineScheduleLabel(
  schedule: ScheduledTaskSchedule,
  timestampFormat: TimestampFormat,
  timeZone?: string,
  runAt?: string | null,
  resolve: MessageResolver = m,
  locale: string = getActiveLocale(),
): string {
  if (schedule.type === "interval") {
    const minutes = schedule.everyMs / 60_000;
    if (Number.isInteger(minutes) && minutes > 0) {
      if (minutes % MINUTES_PER_WEEK === 0) {
        const count = minutes / MINUTES_PER_WEEK;
        return resolve(
          msg`${plural({ count }, { "=1": "Every week", other: part`Every ${{ count }} weeks` })}`,
        );
      }
      if (minutes % MINUTES_PER_DAY === 0) {
        const count = minutes / MINUTES_PER_DAY;
        return resolve(
          msg`${plural({ count }, { "=1": "Every day", other: part`Every ${{ count }} days` })}`,
        );
      }
      if (minutes % MINUTES_PER_HOUR === 0) {
        const count = minutes / MINUTES_PER_HOUR;
        return resolve(
          msg`${plural({ count }, { "=1": "Every hour", other: part`Every ${{ count }} hours` })}`,
        );
      }
    }
  }
  if (schedule.type !== "fixed_time") {
    return scheduleLabel(schedule, timestampFormat, timeZone, runAt, resolve, locale);
  }
  const weekdays = [...new Set(schedule.weekdays ?? [])]
    .filter((day) => day >= 0 && day <= 6)
    .toSorted((a, b) => a - b);
  const time = formatTimeOfDay(schedule.timeOfDay, timestampFormat);
  const zone = scheduleTimeZoneLabel(timeZone, runAt);
  if (weekdays.length === 0 || weekdays.length === 7) {
    return zone === undefined
      ? resolve(msg`Every day at ${{ time }}`)
      : resolve(msg`Every day at ${{ time }} ${{ zone }}`);
  }
  if (weekdays.length === 5 && weekdays.every((day) => day >= 1 && day <= 5)) {
    return zone === undefined
      ? resolve(msg`Every weekday at ${{ time }}`)
      : resolve(msg`Every weekday at ${{ time }} ${{ zone }}`);
  }
  const days = weekdays.map((day) => weekdayShortLabel(day, locale)).join(", ");
  return zone === undefined
    ? resolve(msg`Every ${{ days }} at ${{ time }}`)
    : resolve(msg`Every ${{ days }} at ${{ time }} ${{ zone }}`);
}

/** "8:00 AM" as "8 AM": drops on-the-hour minutes where a day period already reads clearly. */
function compactTimeOfDay(timeOfDay: string, timestampFormat: TimestampFormat): string {
  const time = formatTimeOfDay(timeOfDay, timestampFormat);
  if (!/:00$/.test(timeOfDay) || !/\p{L}/u.test(time)) return time;
  return time.replace(/[:.]00(?!\d)/, "");
}

/**
 * The short form for a routine's row on the bot page: "Weekdays 8 AM", "Daily 9 PM", "Weekly".
 * It leaves out the time zone; the row's menu shows the full schedule.
 */
export function routineScheduleCompactLabel(
  schedule: ScheduledTaskSchedule,
  timestampFormat: TimestampFormat,
  timeZone?: string,
  runAt?: string | null,
  resolve: MessageResolver = m,
  locale: string = getActiveLocale(),
): string {
  if (schedule.type === "interval") {
    const minutes = schedule.everyMs / 60_000;
    if (Number.isInteger(minutes) && minutes > 0) {
      if (minutes % MINUTES_PER_WEEK === 0) {
        const count = minutes / MINUTES_PER_WEEK;
        return resolve(
          msg`${plural({ count }, { "=1": "Weekly", other: part`Every ${{ count }} weeks` })}`,
        );
      }
      if (minutes % MINUTES_PER_DAY === 0) {
        const count = minutes / MINUTES_PER_DAY;
        return resolve(
          msg`${plural({ count }, { "=1": "Daily", other: part`Every ${{ count }} days` })}`,
        );
      }
      if (minutes % MINUTES_PER_HOUR === 0) {
        const count = minutes / MINUTES_PER_HOUR;
        return resolve(
          msg`${plural({ count }, { "=1": "Hourly", other: part`Every ${{ count }} hours` })}`,
        );
      }
    }
  }
  if (schedule.type !== "fixed_time") {
    return routineScheduleLabel(schedule, timestampFormat, timeZone, runAt, resolve, locale);
  }
  const weekdays = [...new Set(schedule.weekdays ?? [])]
    .filter((day) => day >= 0 && day <= 6)
    .toSorted((a, b) => a - b);
  const time = compactTimeOfDay(schedule.timeOfDay, timestampFormat);
  if (weekdays.length === 0 || weekdays.length === 7) {
    return resolve(msg({ context: "a routine's schedule" })`Daily ${{ time }}`);
  }
  if (weekdays.length === 5 && weekdays.every((day) => day >= 1 && day <= 5)) {
    return resolve(msg({ context: "a routine's schedule" })`Weekdays ${{ time }}`);
  }
  const days = weekdays.map((day) => weekdayShortLabel(day, locale)).join(", ");
  return resolve(msg({ context: "a routine's schedule" })`${{ days }} ${{ time }}`);
}
