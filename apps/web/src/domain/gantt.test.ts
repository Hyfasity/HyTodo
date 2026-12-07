import { expect, test } from "vitest";
import type { FolderId } from "../api/types/FolderId";
import type { Task } from "../api/types/Task";
import { projectOf, stepOf, TEMPLATE, windowOf } from "./gantt";

const ME = "019a4b2c-0000-7000-8000-0000000000ee";
const FOLDER = "019a4b2c-0000-7000-8000-0000000000f0" as FolderId;
const id = (n: number) => `019a4b2c-0000-7000-8000-${String(n).padStart(12, "0")}`;
const task = (n: number, title: string, due: string | null, start: string | null = null): Task => ({
  id: id(n), number: n, folder_id: FOLDER, title, description: "", done_at: null, dropped: false, starred: false, start,
  due: due ? { date: due } : null, sort_key: `a${n}`, created_at: 0, updated_at: 0,
  assignees: [], created_by: ME, updated_by: ME, created_via: null, updated_via: null,
});

const lane = (tasks: Task[], from = "2026-11-01", days = 60) => projectOf(FOLDER, "铅笔芯", tasks, from, days)!;
/** 每条：工序 从第几天到第几天 在第几行。 */
const rows = (tasks: Task[]) => lane(tasks).bars.map((bar) => `${stepOf(bar.task.title)} ${bar.from}-${bar.to} r${bar.row}`);

test("同一天的两件事上下叠，各占一整天，谁也不挤成半条", () => {
  const made = lane([task(1, "【铅笔芯】做封面", "2026-11-05"), task(2, "【铅笔芯】粗剪", "2026-11-05")]);
  expect(made.rows).toBe(2);
  expect(made.bars.map((bar) => [bar.from, bar.to, bar.row])).toEqual([[4, 4, 0], [4, 4, 1]]);
});

test("挨着的两天各一件事，还是一行", () => {
  expect(rows([task(1, "【铅笔芯】粗剪", "2026-11-05"), task(2, "【铅笔芯】精剪", "2026-11-06")])).toEqual(["粗剪 4-4 r0", "精剪 5-5 r0"]);
});

test("跨天的条撞上谁，谁就往下让；让出来的空位后面还能补回去", () => {
  // 粗剪 3–6 占满第一行；5 号、6 号的活只得去第二行，7 号的活又能回到第一行。
  const made = lane([
    task(1, "【铅笔芯】粗剪", "2026-11-06", "2026-11-03"),
    task(2, "【铅笔芯】做封面", "2026-11-05"),
    task(3, "【铅笔芯】核对", "2026-11-06"),
    task(4, "【铅笔芯】发布", "2026-11-07"),
  ]);
  expect(made.rows).toBe(2);
  expect(made.bars.map((bar) => [stepOf(bar.task.title), bar.row])).toEqual([["粗剪", 0], ["封面", 1], ["核对", 1], ["发布", 0]]);
});

test("开始日在窗口外面的，从窗口第一天画起；截止日在窗外的裁到窗口边上", () => {
  const made = lane([task(1, "【铅笔芯】拍摄", "2026-11-02", "2026-10-20"), task(2, "【铅笔芯】复盘", "2026-12-31", "2026-11-29")]);
  expect(made.bars.map((bar) => [stepOf(bar.task.title), bar.from, bar.to])).toEqual([
    ["拍摄", 0, 1],
    ["复盘", 28, 59],
  ]);
});

test("发布日取发布那道工序，不取它后面的复盘", () => {
  const made = lane([task(1, "【铅笔芯】互动", "2026-11-09"), task(2, "【铅笔芯】正式发布并回填链接", "2026-11-08"), task(3, "【铅笔芯】复盘", "2026-11-12")]);
  expect(made.publish).toBe("2026-11-08");
  expect(stepOf("【铅笔芯】一次剪辑（粗剪）")).toBe("粗剪");
});

test("确定成片认成定稿，不是上传；模板九步、定稿在精剪和封面之间", () => {
  expect(stepOf("【称米机】AI 动画与微调，确定成片")).toBe("定稿");
  expect(stepOf("【称米机】导出成片，上传投稿后台")).toBe("上传");
  expect(stepOf("【称米机】二次剪辑（精剪）")).toBe("精剪");
  expect(TEMPLATE.map((s) => [s.step, s.before])).toEqual([
    ["文案：定选题，写初稿", 12],
    ["第一次拍摄", 10],
    ["一次剪辑（粗剪）", 9],
    ["二次剪辑（精剪）", 8],
    ["AI 动画与微调，确定成片", 7],
    ["做封面与标题", 6],
    ["导出成片，上传投稿后台", 5],
    ["正式发布并回填链接", 0],
    ["数据复盘：播放、完播、互动", -4],
  ]);
});

test("窗口从今天往前一周、往后一个月，宽了就按屏幕补天数", () => {
  expect(windowOf("2026-11-25", null, null, 0, 52)).toEqual({ from: "2026-11-18", to: "2027-01-01", days: 45 });
  expect(windowOf("2026-11-25", null, null, 52 * 60, 52).days).toBe(60);
  // 有活落在外面，就往外扩到它那天。
  expect(windowOf("2026-11-25", "2026-10-01", "2027-03-01", 0, 52).from).toBe("2026-10-01");
});
