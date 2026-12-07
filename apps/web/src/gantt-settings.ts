// 甘特图的设置（docs/ui/gantt.md）：项目放在哪个文件夹，新建项目时倒排出哪几道工序。都记在这台设备上——
// 各人做法不一样，改各人的，不动账号上的东西。

import type { FolderId } from "./api/types/FolderId";
import type { Board } from "./domain/board";
import { PROJECTS } from "./domain/gantt";
import { useKept } from "./kept";

const ROOT_KEY = "nexttodo.ganttRoot";
const STEPS_KEY = "nexttodo.ganttSteps";
const COLORS_KEY = "nexttodo.ganttColors";

/** 项目的颜色，一个个岔开：都不同的色相才分得清是哪个项目（docs/ui/gantt.md#颜色）。日历上项目下的
 * 事项也用这一个颜色，所以它是项目自己的，不是文件夹图标的那个。 */
export const PROJECT_HEXES = ["#3978e9", "#e0663f", "#8a5a44", "#855bd9", "#d94f80", "#2f9e6f", "#c99a12", "#6b7ce0", "#c2522f", "#0f8fa8", "#9b5de5", "#4a7c25"];

/** 项目 id 到它的颜色。存在这台设备上：同一批项目，甘特图和日历才是一个颜色。 */
type Colors = Record<string, string>;

const parseColors = (kept: string | null): Colors => {
  if (!kept) return {};
  try {
    const parsed = JSON.parse(kept) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Colors) : {};
  } catch {
    return {};
  }
};

/** 给这批项目补齐颜色：已经有的不动（建好的项目颜色不会因为前面多了一个项目就变），没有的按先后
 * 拿下一个还没用过的色。 */
export function fillColors(colors: Colors, ids: FolderId[]): Colors {
  const used = new Set(ids.map((id) => colors[id]).filter((hex): hex is string => !!hex));
  const out = { ...colors };
  let next = 0;
  for (const id of ids) {
    if (out[id]) continue;
    while (used.has(PROJECT_HEXES[next % PROJECT_HEXES.length])) next++;
    out[id] = PROJECT_HEXES[next % PROJECT_HEXES.length];
    used.add(out[id]);
    next++;
  }
  return out;
}

export function useGanttColors(): [Colors, (colors: Colors) => void] {
  const [kept, keep] = useKept(COLORS_KEY);
  return [parseColors(kept), (colors) => keep(JSON.stringify(colors))];
}

/** `f` 往上数到的那个项目：根下面的一层文件夹；根自己不算项目。 */
export function projectUnder(board: Board, root: FolderId, f: FolderId): FolderId | null {
  let at: FolderId | null = f;
  for (let up = 0; at && at !== root && up < 64; up++) {
    const parent = board.parent(at);
    if (parent === root) return at;
    at = parent;
  }
  return null;
}

/** 项目 `f` 的颜色，给不经过 React 的地方（日历取色）用：存着的优先，没存过就按先后现算，
 * 和甘特页打开时补的那一套一样。 */
export function projectHexOn(board: Board, root: FolderId, f: FolderId): string {
  const ids = board.subfolders(root).map((folder) => folder.id);
  return fillColors(parseColors(localStorage.getItem(COLORS_KEY)), ids)[f] ?? PROJECT_HEXES[0];
}

/** 一道工序：叫什么，发布日往前数几天到期（负数是发布之后）。 */
export interface Step {
  step: string;
  before: number;
}

export function useGanttRoot(): [string | null, (id: string) => void] {
  const [kept, keep] = useKept(ROOT_KEY);
  return [kept, keep];
}

export function useGanttSteps(fallback: Step[]): [Step[], (steps: Step[]) => void] {
  const [kept, keep] = useKept(STEPS_KEY);
  return [stepsOf(kept, fallback), (steps) => keep(JSON.stringify(steps))];
}

/** 存着的工序表；改坏了、或是空表，就照默认的来。 */
export function stepsOf(kept: string | null, fallback: Step[]): Step[] {
  if (!kept) return fallback;
  try {
    const parsed = JSON.parse(kept) as unknown;
    if (!Array.isArray(parsed)) return fallback;
    const steps = parsed
      .filter((s): s is Step => !!s && typeof s === "object" && typeof (s as Step).step === "string" && typeof (s as Step).before === "number")
      .map((s) => ({ step: s.step.trim(), before: Math.round(s.before) }))
      .filter((s) => s.step);
    return steps.length ? steps : fallback;
  } catch {
    return fallback;
  }
}

/** 甘特图的根文件夹：存着的那个还在就用它（改名也不怕），不在或没存过就找叫「🎬 内容项目」的那个。 */
export function rootOf(board: Board, kept: string | null): FolderId | null {
  if (kept && board.folder(kept as FolderId)) return kept as FolderId;
  return board.folderTree().find((id): id is FolderId => id !== null && board.folderName(id) === PROJECTS) ?? null;
}

/** 同上，给不经过 React 的地方（日历取色）用。 */
export const ganttRoot = (board: Board) => rootOf(board, localStorage.getItem(ROOT_KEY));
