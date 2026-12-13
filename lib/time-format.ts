export const IST_TIME_ZONE = "Asia/Kolkata";
export const IST_UTC_OFFSET_MINUTES = 330;

type DateValue = Date | string | number;

function toDate(value: DateValue) {
  return value instanceof Date ? value : new Date(value);
}

function format(value: DateValue, options: Intl.DateTimeFormatOptions) {
  const date = toDate(value);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: IST_TIME_ZONE }).format(date).replace(/[\u00a0\u202f]/g, " ");
}

export function formatISTDate(value: DateValue, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) {
  return format(value, options);
}

export function formatISTTime(value: DateValue, options: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit" }) {
  return format(value, options);
}

export function formatISTDateTime(value: DateValue, options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" }) {
  return format(value, options);
}

export function getISTYearMonth(value: DateValue) {
  const date = toDate(value);
  if (!Number.isFinite(date.getTime())) return { year: 0, month: 0 };
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", timeZone: IST_TIME_ZONE }).formatToParts(date);
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value) - 1,
  };
}

export function getISTMonthStart(value: DateValue, monthOffset = 0) {
  const { year, month } = getISTYearMonth(value);
  return new Date(Date.UTC(year, month + monthOffset, 1) - IST_UTC_OFFSET_MINUTES * 60_000);
}

export function getISTMonthKey(value: DateValue) {
  const { year, month } = getISTYearMonth(value);
  return `${year}-${month}`;
}

export function getISTHour(value: DateValue = new Date()) {
  const date = toDate(value);
  if (!Number.isFinite(date.getTime())) return 0;
  return Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: IST_TIME_ZONE }).format(date));
}
