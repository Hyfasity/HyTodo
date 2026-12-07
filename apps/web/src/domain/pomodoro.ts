// The pomodoro as it is kept (docs/ui/focus.md): the shape the page and the desktop app's floating
// window both read and write, `nexttodo.focus` in this window's storage.

/** 番茄的几种长度，分钟；休息固定 5 分钟。不到 25 分钟的没有单独一档：那不算一个番茄，
 * 想短一点做就提前结束，记时长、不种田（docs/ui/focus.md#番茄）。 */
export const LENGTHS = [25, 45, 60];
export const BREAK = 5;
/** 不到这么长的一节不算一个番茄：短的一节仍然记下时长，只是不种到田里（docs/ui/focus.md#番茄）。 */
export const LEAST = 25;
export const KEY = "nexttodo.focus";

export type Mode = "pomodoro" | "count";

/** 一段专注里换过的事项：从走了多少秒起，做的是哪一件。头一截从 0 起，各人自己那一段。 */
export interface Seg {
  at: number;
  task: string;
}

/** 一次专注，和它要接着跑到的时刻；`end` 为空就是停着的。正计时用 `since` 和 `spent` 记走到了哪。
 * `minutes` 一直是这一段专注的长度，休息不占它：歇完还按这个长度再来一段。
 * `segs` 是这一段里换过的事项：中途从 A 换到 B，前面那段仍算 A，后面那段算 B
 * （docs/ui/focus.md#番茄）。 */
export interface Saved {
  mode: Mode;
  phase: "work" | "break";
  minutes: number;
  end: number | null;
  left: number;
  task: string;
  /** 正计时这一跑从哪一刻起算，停着就是 null。 */
  since: number | null;
  /** 正计时里已经攒下的秒数，暂停之后接着走。 */
  spent: number;
  segs?: Seg[];
}

/** 一截专注：做了哪件事，多少秒。 */
export interface Slice {
  task: string;
  seconds: number;
}

/** 把一段专注按换过的事项切开：`segs` 记的是「从走了多少秒起改做哪件」，头一截是 `task`。
 * 太短的碎截（不到半分钟）并进前面那一截，免得记出些 1 分钟的流水账。 */
export function slices(segs: Seg[] | undefined, total: number, task: string): Slice[] {
  const list = [{ at: 0, task }, ...(segs ?? [])].filter((s) => s.at >= 0 && s.at < total).sort((a, b) => a.at - b.at);
  const out: Slice[] = [];
  for (let i = 0; i < list.length; i++) {
    const to = i + 1 < list.length ? list[i + 1].at : total;
    const seconds = Math.round(to - list[i].at);
    if (seconds <= 0) continue;
    const last = out[out.length - 1];
    if (last && seconds < 30) last.seconds += seconds;
    else out.push({ task: list[i].task, seconds });
  }
  return out;
}

export const read = (): Saved => {
  const blank: Saved = { mode: "pomodoro", phase: "work", minutes: 25, end: null, left: 25 * 60, task: "", since: null, spent: 0 };
  try {
    const raw = localStorage.getItem(KEY);
    // 老版本存的没有模式和正计时的字段，缺的按番茄算。
    if (raw) {
      const saved = { ...blank, ...(JSON.parse(raw) as Partial<Saved>) };
      // 更老的版本把休息的 5 分钟写进了 `minutes`，还有过 15 分钟一档，都不再是能挑的长度：
      // 按 25 分钟算，正跑着的那一段留着已经走掉的剩余时间。
      if (saved.phase === "work" && !LENGTHS.includes(saved.minutes)) {
        const minutes = 25;
        return { ...saved, minutes, left: saved.end === null ? minutes * 60 : Math.min(saved.left, minutes * 60) };
      }
      return saved;
    }
  } catch {
    // 坏了的就当没有，从头开始。
  }
  return blank;
};

/** Writes it down for the other windows, the main one and the floating one, to read. */
export const write = (saved: Saved) => localStorage.setItem(KEY, JSON.stringify(saved));

/** `25:00`，或者走过头一小时的 `1:05:20`。 */
export const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
};

/** What a saved timer reads as at `now`: what is left, what is spent, how far round it is, running. */
export function stateOf(saved: Saved, now: number) {
  const counting = saved.mode === "count";
  const spent = saved.spent + (saved.since === null ? 0 : (now - saved.since) / 1000);
  const left = saved.end === null ? saved.left : Math.max(0, Math.round((saved.end - now) / 1000));
  const running = counting ? saved.since !== null : saved.end !== null;
  // 休息固定 5 分钟，`minutes` 留给下一段专注。
  const total = saved.phase === "break" ? BREAK * 60 : saved.minutes * 60;
  // 正计时没有终点，圈就按一小时转一圈：走得再久也不会卡在满格上。
  const share = counting ? (Math.floor(spent) % 3600) / 3600 : total ? Math.min(1, 1 - left / total) : 0;
  const shown = counting ? Math.floor(spent) : left;
  return { counting, spent, left, running, total, share, shown };
}
