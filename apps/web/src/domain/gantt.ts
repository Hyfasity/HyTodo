// The gantt page (docs/ui/gantt.md): a project a lane, a task a bar from the day it starts to the day it
// is due, over a window of days that starts a week back and runs a month on from today. Only the
// projects under the projects folder are on it: a lane is one of its folders, not a task's title.

import type { FolderId } from "../api/types/FolderId";
import type { Task } from "../api/types/Task";
import { day } from "./dates";

/** The folder the projects sit in: each folder inside it is one project, and its tasks are its steps. */
export const PROJECTS = "🎬 内容项目";

/** A task where it runs in its project: `from` and `to`, days from the window's first, both included,
 * and the `row` it sits in — a row down for each bar it runs into, never squeezed sideways. */
export interface Bar {
  task: Task;
  from: number;
  to: number;
  row: number;
}

export interface Project {
  id: FolderId;
  name: string;
  /** The day it goes out: the day its 发布 step is due, or the last day it has, none while it has no
   * step with a due date. */
  publish: string | null;
  bars: Bar[];
  /** The rows (days) it takes: more than one where bars overlap. */
  rows: number;
}

const DAY = 86_400_000;

/** How many days `date` is from `from`. */
export const daysAt = (from: string, date: string) => Math.round((day(date).getTime() - day(from).getTime()) / DAY);

/** `date` moved by `n` days. */
export function plusDays(date: string, n: number) {
  const d = day(date);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Days the window has before today: the week just gone, to see what was done. */
export const BACK = 7;
/** Days it has after today: a month on, to see the next project begin. */
export const AHEAD = 30;
/** However much work there is, the window stops here. */
export const MOST = 130;

/** The days to show, from `today`: the week back and the month on, widened to hold `first` and `last`
 * (the work there is), and then filled out to `width` at `colw` a day so that it is not left half empty. */
export function windowOf(today: string, first: string | null, last: string | null, width: number, colw: number) {
  let from = plusDays(today, -BACK);
  let to = plusDays(today, AHEAD);
  if (first && first < from) from = first;
  if (last && last > to) to = last;
  const atLeast = Math.max(45, Math.floor(width / colw));
  let days = daysAt(from, to) + 1;
  if (days < atLeast) {
    days = atLeast;
    to = plusDays(from, days - 1);
  }
  if (days > MOST) {
    days = MOST;
    to = plusDays(from, days - 1);
  }
  return { from, to, days };
}

/** The steps a project's way to publishing is made of, in the order they come (docs/ui/gantt.md). The
 * first of the patterns a title matches names it, so the shorter word wins where both would fit. */
const STEPS: [RegExp, string][] = [
  [/二剪|二次剪辑|精剪/, "精剪"],
  [/一剪|一次剪辑|粗剪|初剪/, "粗剪"],
  // 定稿 before 上传: 确定成片 also says 成片, but it is the cut being settled, not the posting.
  [/确定成片|定稿/, "定稿"],
  // 封面 comes before 上传 and 核对: a title that makes the cover is not the one that posts it.
  [/封面|封标|标题/, "封面"],
  [/核对|检查/, "核对"],
  [/上传|投稿|封装|导出|成片/, "上传"],
  [/发布/, "发布"],
  // 复盘 before 互动: the review counts the comments too, but it is the review.
  [/复盘|数据/, "复盘"],
  [/互动|评论|回复/, "互动"],
  [/拍/, "拍摄"],
  [/文案|脚本/, "文案"],
];

/** What a bar says: the step of a project the task is, in two or three words — 文案, 精剪, 发布 — and
 * what is left of its title where it is none of them. */
export function stepOf(title: string) {
  const bare = title.replace(/^【[^】]+】\s*/, "").trim();
  for (const [pattern, name] of STEPS) if (pattern.test(bare)) return name;
  const head = bare.split(/[：:（(、]/)[0].trim();
  return (head || bare || title).slice(0, 4);
}

/** The steps of the way a project goes to publishing, as a new project is given them: the words, and
 * how many days before the day it goes out each is due (docs/ui/gantt.md#新建项目). 核对 and 互动 are
 * not steps of their own — every step is checked as it is done, and replying to comments is part of the
 * review — but the words are still read, for projects made before they went. */
export const TEMPLATE: { step: string; before: number }[] = [
  { step: "文案：定选题，写初稿", before: 12 },
  { step: "第一次拍摄", before: 10 },
  { step: "一次剪辑（粗剪）", before: 9 },
  { step: "二次剪辑（精剪）", before: 8 },
  { step: "AI 动画与微调，确定成片", before: 7 },
  { step: "做封面与标题", before: 6 },
  { step: "导出成片，上传投稿后台", before: 5 },
  { step: "正式发布并回填链接", before: 0 },
  { step: "数据复盘：播放、完播、互动", before: -4 },
];

/** `tasks` of the project `id` over the `days` from `from`, packed into a lane. */
export function projectOf(id: FolderId, name: string, tasks: Task[], from: string, days: number): Project | null {
  const bars: Bar[] = [];
  let last: string | null = null;
  let goes: string | null = null;
  for (const task of tasks) {
    if (!task.due) continue;
    if (!last || task.due.date > last) last = task.due.date;
    // The day it goes out is the one its 发布 step is due, not the review after it.
    if (!goes && stepOf(task.title) === "发布") goes = task.due.date;
    const due = daysAt(from, task.due.date);
    // From the day it starts, where that is in this window; one due alone is one day long.
    const begins = task.start && task.start <= task.due.date ? daysAt(from, task.start) : due;
    // 一头在窗口里的就画：跨过窗口边的裁到边上，整条都在窗外的才不要。不然一个长项目会整条消失。
    if (Math.min(begins, due) >= days || due < 0) continue;
    bars.push({ task, from: Math.max(0, Math.min(begins, due)), to: Math.min(days - 1, due), row: 0 });
  }
  return bars.length ? { id, name, publish: goes ?? last, ...pack(bars) } : null;
}

/** The rows of one lane: a bar goes in the first row whose last bar is done before it begins, so that
 * two bars running over the same day sit one above the other and the lane is as tall as it needs. */
function pack(bars: Bar[]): Pick<Project, "bars" | "rows"> {
  bars.sort(
    (a, b) => a.from - b.from || b.to - a.to || (a.task.due?.time ?? "").localeCompare(b.task.due?.time ?? "") || a.task.title.localeCompare(b.task.title, "zh"),
  );
  // Where each row ends, in days from the window's first: `to` + 1 is the first day it is free again.
  const ends: number[] = [];
  for (const bar of bars) {
    let row = ends.findIndex((end) => end <= bar.from);
    if (row < 0) {
      row = ends.length;
      ends.push(bar.to + 1);
    } else ends[row] = bar.to + 1;
    bar.row = row;
  }
  return { bars, rows: Math.max(1, ends.length) };
}

/** What a lane says for a keyword: its name, or one of its steps', as 铅笔芯 is found by 铅笔芯. */
export const finding = (lane: Project, keyword: string) =>
  !keyword || lane.name.includes(keyword) || lane.bars.some((bar) => bar.task.title.includes(keyword));
