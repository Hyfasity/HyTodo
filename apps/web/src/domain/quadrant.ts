// 四象限（docs/ui/next.md#四象限、docs/design.md#界面）：星标是重要，逾期或今天到期是紧急。仪表盘上那四格
// 和“接下来”的筛选都用这一份判断，两处数出来的是同一批事。

import type { Task } from "../api/types/Task";
import { dueKind } from "./dates";

export const QUADRANTS = ["q1", "q2", "q3", "q4"] as const;
export type Quadrant = (typeof QUADRANTS)[number];

/** 格子里的名字，和仪表盘上写的完全一样。 */
export const QUADRANT_NAMES: Record<Quadrant, string> = {
  q1: "重要且紧急",
  q2: "重要不紧急",
  q3: "紧急不重要",
  q4: "不重要不紧急",
};

/** 紧急：已经逾期，或者今天到期——有时间的按钟点算，过了那个点就是逾期。 */
export const urgent = (task: Task, now: Date) => {
  if (!task.due) return false;
  const kind = dueKind(task.due, now);
  return kind === "overdue" || kind === "today";
};

/** 重要：加了星（docs/design.md#星标）。没有截至时间也不加星的，落在“不重要不紧急”。 */
export const quadrantOf = (task: Task, now: Date): Quadrant =>
  task.starred ? (urgent(task, now) ? "q1" : "q2") : urgent(task, now) ? "q3" : "q4";
