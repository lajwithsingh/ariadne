/** Calendar handling shared by the rule compiler and patient timeline. */
import type { Duration, Fact } from "./contracts.js";

const dayMs = 86_400_000;

/** Number of UTC days from the epoch for a date-only ISO value. */
export function utcEpochDay(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).valueOf() / dayMs;
}

/** Convert a UTC epoch-day offset to a date for calendar calculations. */
export function dateFromEpochDay(day: number): Date {
  return new Date(day * dayMs);
}
const numberWords: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

/** A duration quantity expressed as a decimal or a small number word. */
export const durationNumberPattern = `(?:\\d+(?:\\.\\d+)?|${Object.keys(numberWords).join("|")})`;

/** Supported English calendar duration units. */
export const durationUnitPattern = "(?:days?|weeks?|months?|years?)";

/** Convert a supported number and calendar unit into a duration. */
export function parseDuration(count: string, unit: string): Duration | undefined {
  const key = count.toLowerCase();
  const n = Object.hasOwn(numberWords, key) ? numberWords[key] : Number(count);
  const singular = unit.toLowerCase().replace(/s$/, "");
  if (!Number.isFinite(n) || n < 0) return;
  if (singular === "day" || singular === "week" || singular === "month" || singular === "year")
    return { n, unit: singular };
}

/** Shift one explicit UTC calendar date, clamping month-end dates to the target month. */
export function shiftCalendarDate(date: Date, duration: Duration, direction: -1 | 1): Date {
  const shifted = new Date(date.valueOf());
  const daysPerUnit = { day: 1, week: 7, month: 30.4375, year: 365.25 };
  if (duration.unit === "day" || duration.unit === "week" || !Number.isInteger(duration.n)) {
    shifted.setUTCDate(shifted.getUTCDate() + direction * Math.round(duration.n * daysPerUnit[duration.unit]));
    return shifted;
  }
  const day = date.getUTCDate();
  const months = duration.unit === "year" ? duration.n * 12 : duration.n;
  shifted.setUTCMonth(shifted.getUTCMonth() + direction * months, 1);
  const monthEnd = new Date(shifted.valueOf());
  monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
  shifted.setUTCDate(Math.min(day, monthEnd.getUTCDate()));
  return shifted;
}

const relative = new RegExp(
  `\\b(${durationNumberPattern})\\s+(${durationUnitPattern})\\s+ago\\b|\\blast\\s+(day|week|month|year)\\b`,
  "gi",
);
const absolute = /\b(?:(?:since|on)\s+)?(\d{4}-\d{2}-\d{2})\b|\b(?:since|in)\s+((?:19|20)\d{2})\b/gi;

/** Resolve the closest explicit time phrase in a mention's clause against the supplied date. */
export function mentionTime(text: string, span: { start: number; end: number }, refDate: Date): Fact["when"] {
  const distance = (match: RegExpExecArray) =>
    Math.max(span.start - (match.index + match[0].length), match.index - span.end, 0);
  let best: { date: Date; distance: number } | undefined;
  for (const match of text.matchAll(relative)) {
    const duration = match[3] ? parseDuration("1", match[3]) : parseDuration(match[1], match[2]);
    if (!duration) continue;
    const date = shiftCalendarDate(refDate, duration, -1);
    const gap = distance(match);
    if (date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999 && (!best || gap < best.distance))
      best = { date, distance: gap };
  }
  for (const match of text.matchAll(absolute)) {
    const value = match[1] ?? `${match[2]}-01-01`;
    const date = new Date(`${value}T00:00:00Z`);
    const gap = distance(match);
    if (Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value) && (!best || gap < best.distance)) {
      best = { date, distance: gap };
    }
  }
  if (best)
    return {
      at: best.date.toISOString().slice(0, 10),
      agoDays: Math.round((refDate.valueOf() - best.date.valueOf()) / dayMs),
    };
}
