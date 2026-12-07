// 时间轴露哪一段（docs/ui/calendar.md#时间轴）：默认 8:00 到 24:00，上下班时间不一样的人可以自己改，
// 比如上夜班的把它挪到 18:00 到次日 6:00 那一段。和日历的视图选择一样，记在这台设备上。

import { useKept } from "./kept";

const KEY = "nexttodo.timeRange";

/** 一天里看得见的那一段，按小时：`from` 从几点起，`to` 到几点（24 是午夜）。 */
export interface TimeRange {
  from: number;
  to: number;
}

export const DEFAULT_TIME_RANGE: TimeRange = { from: 8, to: 24 };

/** 至少露一段：开始和结束差得不够就把这一格挪开，不会露成空的。 */
export function timeRange(kept: string | null): TimeRange {
  const m = kept?.match(/^(\d{1,2})-(\d{1,2})$/);
  if (!m) return DEFAULT_TIME_RANGE;
  const from = Math.min(23, Math.max(0, Number(m[1])));
  const to = Math.min(24, Math.max(1, Number(m[2])));
  return to > from ? { from, to } : DEFAULT_TIME_RANGE;
}

export function useTimeRange(): [TimeRange, (range: TimeRange) => void] {
  const [kept, keep] = useKept(KEY);
  return [timeRange(kept), (range) => keep(`${range.from}-${range.to}`)];
}
