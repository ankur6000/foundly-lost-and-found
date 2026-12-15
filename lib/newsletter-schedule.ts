import { IST_TIME_ZONE, IST_UTC_OFFSET_MINUTES } from "@/lib/time-format";

export const NEWSLETTER_INTERVAL_UNITS = ["SECOND", "MINUTE", "HOUR", "MONTH"] as const;
export type NewsletterIntervalUnit = (typeof NEWSLETTER_INTERVAL_UNITS)[number];

/** Calculate a cadence without month-end rollover surprises (for example, Jan 31 -> Feb 28). */
export function nextNewsletterRun(from: Date, every: number, unit: NewsletterIntervalUnit) {
  const interval = Math.max(1, Math.min(999, Math.floor(every) || 1));
  const next = new Date(from);
  if (unit === "SECOND") next.setTime(next.getTime() + interval * 1_000);
  else if (unit === "MINUTE") next.setTime(next.getTime() + interval * 60_000);
  else if (unit === "HOUR") next.setTime(next.getTime() + interval * 3_600_000);
  else {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: IST_TIME_ZONE, year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
    }).formatToParts(next);
    const part = (type: "year" | "month" | "day" | "hour" | "minute" | "second") => Number(parts.find((value) => value.type === type)?.value);
    const year = part("year");
    const month = part("month") - 1;
    const day = part("day");
    const hour = part("hour");
    const minute = part("minute");
    const second = part("second");
    const targetMonth = new Date(Date.UTC(year, month + interval, 1));
    const lastDay = new Date(Date.UTC(targetMonth.getUTCFullYear(), targetMonth.getUTCMonth() + 1, 0)).getUTCDate();
    const targetISTWallTime = Date.UTC(targetMonth.getUTCFullYear(), targetMonth.getUTCMonth(), Math.min(day, lastDay), hour, minute, second, next.getUTCMilliseconds());
    next.setTime(targetISTWallTime - IST_UTC_OFFSET_MINUTES * 60_000);
  }
  return next;
}

export function newsletterIntervalLabel(every: number, unit: NewsletterIntervalUnit) {
  const names: Record<NewsletterIntervalUnit, [string, string]> = {
    SECOND: ["second", "seconds"], MINUTE: ["minute", "minutes"], HOUR: ["hour", "hours"], MONTH: ["month", "months"],
  };
  const amount = Math.max(1, Math.floor(every) || 1);
  return `every ${amount} ${names[unit][amount === 1 ? 0 : 1]}`;
}
