import { expect, test } from "vitest";
import type { Task } from "../api/types/Task";
import { quadrantOf } from "./quadrant";

const ME = "019a4b2c-0000-7000-8000-0000000000ee";
const task = (n: number, extra: Partial<Task>): Task => ({
  id: `019a4b2c-0000-7000-8000-${String(n).padStart(12, "0")}`, number: n, folder_id: null, title: `${n}`, description: "",
  done_at: null, dropped: false, starred: false, start: null, due: null, sort_key: `a${n}`, created_at: 0, updated_at: 0,
  assignees: [], created_by: ME, updated_by: ME, created_via: null, updated_via: null, ...extra,
});
const NOW = new Date(2026, 11, 5, 10, 0);

test("four quadrants: starred is important, overdue or due today is urgent", () => {
  expect(quadrantOf(task(1, { starred: true, due: { date: "2026-12-04" } }), NOW)).toBe("q1");
  // 今天到期、时间已过：也是紧急。
  expect(quadrantOf(task(2, { starred: true, due: { date: "2026-12-05", time: "09:00" } }), NOW)).toBe("q1");
  expect(quadrantOf(task(3, { starred: true, due: { date: "2026-12-09" } }), NOW)).toBe("q2");
  expect(quadrantOf(task(4, { starred: true }), NOW)).toBe("q2");
  expect(quadrantOf(task(5, { due: { date: "2026-12-05", time: "18:00" } }), NOW)).toBe("q3");
  expect(quadrantOf(task(6, { due: { date: "2026-12-05" } }), NOW)).toBe("q3");
  expect(quadrantOf(task(7, { due: { date: "2026-12-09" } }), NOW)).toBe("q4");
  expect(quadrantOf(task(8, {}), NOW)).toBe("q4");
});
