import { expect, test } from "vitest";
import type { Extra } from "../api/types/Extra";
import type { ExtraId } from "../api/types/ExtraId";
import type { Mode } from "../api/types/Mode";
import { counted, dayNumber, nextOf, occurrences, ordered } from "./anniversary";
import { lunarDate } from "./lunar";

const id = (n: number) => `019a4b2c-0000-7000-8000-${String(n).padStart(12, "0")}` as ExtraId;

const day = (n: number, over: { day?: string; yearly?: boolean; lunar?: boolean; mode?: Mode; title?: string } = {}): Extra => ({
  kind: "anniversary",
  id: id(n),
  title: over.title ?? `日子 ${n}`,
  day: over.day ?? "1990-05-20",
  yearly: over.yearly ?? true,
  lunar: over.lunar ?? false,
  mode: over.mode ?? "countdown",
  note: "",
});

test("倒数的：今年还没到就在今年，过了就到明年", () => {
  const a = day(1, { day: "1990-05-20" }) as Extract<Extra, { kind: "anniversary" }>;
  expect(nextOf(a, "2026-05-01")).toBe("2026-05-20");
  expect(counted(a, "2026-05-01")).toEqual({ days: 19, up: false, date: "2026-05-20" });
  expect(nextOf(a, "2026-05-21")).toBe("2027-05-20");
  // 当天就是 0 天。
  expect(counted(a, "2026-05-20")).toEqual({ days: 0, up: false, date: "2026-05-20" });
});

test("2 月 29 日在平年落到 28 日", () => {
  const a = day(1, { day: "1992-02-29" }) as Extract<Extra, { kind: "anniversary" }>;
  expect(nextOf(a, "2026-02-01")).toBe("2026-02-28");
  expect(nextOf(a, "2028-02-01")).toBe("2028-02-29");
});

test("正数的：从那天往回数，还没到就还是往后看", () => {
  const born = day(1, { day: "1994-10-09", mode: "elapsed" }) as Extract<Extra, { kind: "anniversary" }>;
  expect(counted(born, "2026-12-01")).toEqual({ days: dayNumber("2026-12-01") - dayNumber("1994-10-09"), up: true, date: "1994-10-09" });
  expect(counted(born, "1994-10-01").up).toBe(false);
});

test("不重复的日子：过了就算已经过了多少天", () => {
  const once = day(1, { day: "2026-01-01", yearly: false }) as Extract<Extra, { kind: "anniversary" }>;
  expect(counted(once, "2026-12-01")).toEqual({ days: 334, up: true, date: "2026-01-01" });
  expect(counted(day(2, { day: "2026-12-25", yearly: false }) as Extract<Extra, { kind: "anniversary" }>, "2026-12-01").days).toBe(24);
});

test("农历的生日：每年落在农历的同一天", () => {
  // 2026-02-17 是农历正月初一。
  const l = lunarDate("2026-02-17");
  expect(l).toMatchObject({ month: 1, day: 1 });
  const a = day(1, { day: "2025-01-29", lunar: true }) as Extract<Extra, { kind: "anniversary" }>;
  expect(lunarDate("2025-01-29")).toMatchObject({ month: 1, day: 1 });
  expect(nextOf(a, "2026-02-01")).toBe("2026-02-17");
  // 当天算作下一次，不再推到明年。
  expect(nextOf(a, "2026-02-17")).toBe("2026-02-17");
});

test("排序：先排要到的，再排已经过去的；各按天数从小到大", () => {
  const list = [
    day(1, { day: "1990-06-01", title: "远" }),
    day(2, { day: "1994-10-09", mode: "elapsed", title: "出生" }),
    day(3, { day: "1990-12-05", title: "近" }),
  ] as Extract<Extra, { kind: "anniversary" }>[];
  expect(ordered(list, "2026-12-01").map((x) => x.a.title)).toEqual(["近", "远", "出生"]);
});

test("一天里有哪几个日子", () => {
  const list = [
    day(1, { day: "1990-12-05" }),
    day(2, { day: "2026-12-05", yearly: false }),
    day(3, { day: "1990-12-06" }),
  ] as Extract<Extra, { kind: "anniversary" }>[];
  const found = occurrences(list, ["2026-12-05", "2026-12-06"]);
  expect(found.get("2026-12-05")?.map((a) => a.id)).toEqual([id(1), id(2)]);
  expect(found.get("2026-12-06")?.map((a) => a.id)).toEqual([id(3)]);
});
