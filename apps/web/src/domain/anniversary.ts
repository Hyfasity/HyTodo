// The days counted (docs/ui/dates.md): a birthday, an anniversary, the day someone was born. Counted
// down to the next time it comes, or up from the day it was — not a task, nothing to tick.

import type { Extra } from "../api/types/Extra";
import { lunarDate, monthOn, monthOf, dayOf } from "./lunar";

export type Anniversary = Extract<Extra, { kind: "anniversary" }>;

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** The day as a count of days since 1970-01-01, in UTC, so that it never shifts with the clock. */
export const dayNumber = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};

/** The day `n` days from 1970-01-01, as `YYYY-MM-DD`. */
export const dateOfDay = (n: number) => {
  const d = new Date(n * DAY);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/** The day it comes next, `today` or later: the same day each year for one that repeats, a lunar one
 * by the lunar calendar, and the day itself for one that doesn't. A day already past and not
 * repeating has no next time: it is the day itself. */
export function nextOf(a: Anniversary, today: string): string {
  if (!a.yearly) return a.day;
  if (a.lunar) {
    const l = lunarDate(a.day);
    const from = monthOf(dayNumber(a.day));
    if (!l || from === undefined) return a.day;
    // The same month and day, each lunar year on: a leap month's day falls in the plain month then.
    for (let k = 0; k < 240; k++) {
      const i = monthOn(from, k * 12, true);
      if (i === undefined) break;
      const date = dateOfDay(dayOf(i, l.day));
      if (date >= today && date >= a.day) return date;
    }
    return a.day;
  }
  const [y0, m, d] = a.day.split("-").map(Number);
  for (let y = Math.max(y0, Number(today.slice(0, 4))); y < y0 + 300; y++) {
    // 2 月 29 日在平年落到 28 日。
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const date = `${y}-${pad(m)}-${pad(Math.min(d, last))}`;
    if (date >= today && date >= a.day) return date;
  }
  return a.day;
}

/** How it reads now: the days left until it comes (`up` false), or the days since it was (`up` true). */
export interface Counted {
  days: number;
  up: boolean;
  /** The day counted to or from. */
  date: string;
}

export function counted(a: Anniversary, today: string): Counted {
  if (a.mode === "elapsed") {
    const days = dayNumber(today) - dayNumber(a.day);
    return { days: Math.abs(days), up: days >= 0, date: a.day };
  }
  const date = nextOf(a, today);
  const days = dayNumber(date) - dayNumber(today);
  return days >= 0 ? { days, up: false, date } : { days: -days, up: true, date: a.day };
}

/** The order the list has: the ones still to come first, soonest at the top, then the ones counted up,
 * the most recent first. */
export function ordered(list: Anniversary[], today: string): { a: Anniversary; at: Counted }[] {
  return list
    .map((a) => ({ a, at: counted(a, today) }))
    .sort((x, y) => Number(x.at.up) - Number(y.at.up) || x.at.days - y.at.days || x.a.title.localeCompare(y.a.title, "zh"));
}

/** Which anniversaries fall on each of `dates`: a repeating one matching the day it comes that year,
 * lunar ones included. */
export function occurrences(list: Anniversary[], dates: string[]): Map<string, Anniversary[]> {
  const found = new Map<string, Anniversary[]>();
  for (const date of dates) {
    for (const a of list) {
      const hits = a.yearly ? nextOf(a, date) === date : a.day === date;
      if (hits) found.set(date, [...(found.get(date) ?? []), a]);
    }
  }
  return found;
}

/** What a day is, said in one line: `已过 4568 天` or `还有 31 天`. */
export const countedText = (at: Counted) => (at.up ? `已过 ${at.days} 天` : `还有 ${at.days} 天`);

/** `2026-12-01` as `12月1日`, with the year where it is another one. */
export function dayText(date: string, today: string) {
  const [y, m, d] = date.split("-").map(Number);
  return y === Number(today.slice(0, 4)) ? `${m}月${d}日` : `${y}年${m}月${d}日`;
}
