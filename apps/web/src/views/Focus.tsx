// The pomodoro (docs/ui/focus.md): a stretch of focus, then a short break, each finished stretch kept
// as a focus session — the same three things TickTick keeps, minutes and the task and when — so that
// what was done elsewhere can be brought in later. Two ways to run it: a length counted down, or a clock
// counted up that is written down when it is stopped.

import { Pause, PictureInPicture2, Play, RotateCcw, SkipForward, Square, Coffee } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { Extra } from "../api/types/Extra";
import type { ExtraId } from "../api/types/ExtraId";
import type { Op } from "../api/types/Op";
import type { TaskId } from "../api/types/TaskId";
import { dateOfDay, dayNumber, dayText } from "../domain/anniversary";
import { BREAK, KEY, LEAST, LENGTHS, type Mode, type Saved, clock, read, slices, stateOf, write } from "../domain/pomodoro";
import { app } from "../api/http";
import { inFocus, showFocus } from "../desktop";
import { isoDate } from "../domain/dates";
import { useCommit, useView } from "../session";
import { useFeedback } from "../ui/feedback";
import { Mascot } from "../ui/mascot";
import { Icon } from "../ui/icons";
import { ring } from "../ui/ring";
import { Farm, FarmMonth } from "./Farm";
import { FocusStats } from "./FocusStats";

/** `14:20` for today, `昨天 14:20` for yesterday, `11月28日` for further back: a log running over
 * several days says which day each stretch was on. */
function when(ms: number, today: string) {
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = isoDate(d);
  if (day === today) return hm;
  const back = Math.round((new Date(today + "T00:00:00").getTime() - new Date(day + "T00:00:00").getTime()) / 86_400_000);
  return back === 1 ? `昨天 ${hm}` : `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function Focus() {
  const { board } = useView();
  const commit = useCommit();
  const { snack } = useFeedback();
  const [saved, setSaved] = useState<Saved>(read);
  const [now, setNow] = useState(() => Date.now());
  /** 田里看的是哪一天，默认今天。 */
  const [day, setDay] = useState(() => board.now.today);
  /** 数据页开着没有：整页的统计，不只是这一天。 */
  const [stats, setStats] = useState(false);
  const recorded = useRef<number | null>(null);

  const { counting, spent, left, running, total, share, shown } = stateOf(saved, now);
  /** 这一段走完了，停在这儿等人点「开始休息」：不自己进休息。 */
  const finished = !counting && saved.phase === "work" && saved.end === null && left === 0;

  const keep = (next: Saved) => {
    setSaved(next);
    write(next);
  };

  /** 事项的标题，写进记录里：以后统计「常做的事」用得上。 */
  const titleOf = (id?: string) => (id ? board.task(id as TaskId)?.title : undefined);

  /** 把刚走完的这一段按换过的事项切成几笔记下：从头那一件起，换到哪件就从那一刻起算
   * （docs/ui/focus.md#番茄）。`secs` 是实际走了多少秒。 */
  const remember = (secs: number) => {
    const began = Date.now() - secs * 1000;
    const ops: Op[] = [];
    let at = 0;
    for (const slice of slices(saved.segs, secs, saved.task)) {
      const focus: Extra = {
        kind: "focus",
        id: uuidv7() as ExtraId,
        ...(slice.task && { task_id: slice.task as TaskId }),
        started_at: began + at * 1000,
        // 一截至少记一分钟：碎到分以下的并进前面那一截了（domain/pomodoro.ts 的 slices）。
        minutes: Math.max(1, Math.round(slice.seconds / 60)),
        ...(titleOf(slice.task) && { label: titleOf(slice.task) }),
      };
      at += slice.seconds;
      ops.push({ op: "extra.put", extra: focus });
    }
    if (ops.length) commit(ops);
  };

  /** 计时中换一件事：这一刻起算新的那件，前面走过的仍算原来那件。停着的时候换，直接换。 */
  const setTask = (id: string) => {
    if (!running) {
      keep({ ...saved, task: id });
      return;
    }
    const at = Math.round(counting ? spent : saved.minutes * 60 - left);
    keep({ ...saved, task: id, segs: [...(saved.segs ?? [{ at: 0, task: saved.task }]), { at, task: id }] });
  };

  // 浮窗开始、暂停、跳过写的也是这一份：这边听到了就跟着走，两边永远是同一个番茄。
  useEffect(() => {
    const heard = (e: StorageEvent) => {
      if (e.key === KEY) {
        setSaved(read());
        setNow(Date.now());
      }
    };
    window.addEventListener("storage", heard);
    return () => window.removeEventListener("storage", heard);
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [running]);

  // 走到了：响一声，专注记一段，然后停在这儿等用户自己点「开始休息」——不替他决定要不要歇。
  useEffect(() => {
    if (counting || saved.end === null || left > 0 || recorded.current === saved.end) return;
    recorded.current = saved.end;
    ring();
    if (saved.phase === "break") {
      keep({ ...saved, phase: "work", end: null, left: saved.minutes * 60 });
      snack("休息好了，接着来");
      return;
    }
    // 中途换过事项就按换的次数切成几笔，各归各的（docs/ui/focus.md#番茄）。
    remember(saved.minutes * 60);
    keep({ ...saved, end: null, left: 0, segs: undefined });
    snack(`专注 ${saved.minutes} 分钟，记下了。点「开始休息」歇 ${BREAK} 分钟`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, saved.end]);

  const start = () => {
    setNow(Date.now());
    // 从头开始的这一跑，记下开头做的是哪件；接着走的那一跑，已经记着的几截留着。
    const fresh = counting ? spent === 0 : left === saved.minutes * 60;
    const segs = fresh ? [{ at: 0, task: saved.task }] : saved.segs;
    if (counting) keep({ ...saved, phase: "work", since: Date.now(), segs });
    else keep({ ...saved, end: Date.now() + left * 1000, segs });
  };
  const pause = () => (counting ? keep({ ...saved, since: null, spent: Math.round(spent) }) : keep({ ...saved, end: null, left }));
  const reset = () =>
    counting
      ? keep({ ...saved, phase: "work", since: null, spent: 0, segs: undefined })
      : keep({ ...saved, phase: "work", end: null, left: saved.minutes * 60, segs: undefined });
  /** 这一段完了，用户点了才歇。 */
  const rest = () => keep({ ...saved, phase: "break", end: Date.now() + BREAK * 60_000, left: BREAK * 60, segs: undefined });
  const skip = () => keep({ ...saved, phase: "work", end: null, left: saved.minutes * 60, segs: undefined });
  const pick = (minutes: number) => keep({ ...saved, phase: "work", minutes, end: null, left: minutes * 60, segs: undefined });
  const swap = (mode: Mode) =>
    keep({ ...saved, mode, phase: "work", end: null, left: saved.minutes * 60, since: null, spent: 0, segs: undefined });

  /** 正计时停下就写一笔：四舍五入到分钟，不足一分钟也算一分钟；中途换过事项就按段记。 */
  const finish = () => {
    const secs = Math.max(0, Math.round(spent));
    const minutes = Math.max(1, Math.round(secs / 60));
    if (secs > 0) remember(secs);
    keep({ ...saved, phase: "work", end: null, left: saved.minutes * 60, since: null, spent: 0, segs: undefined });
    snack(`正计时 ${minutes} 分钟，记下了`);
  };

  /** 番茄没走完就结束：走过的那些分钟照实记下；不够 25 分钟不算一个番茄，也当场说清楚，
   * 不等人把指针停在按钮上才看见（docs/ui/focus.md#番茄）。 */
  const stopEarly = () => {
    const secs = Math.max(0, Math.round(saved.minutes * 60 - left));
    const minutes = Math.floor(secs / 60);
    if (minutes === 0) {
      keep({ ...saved, end: null, left: saved.minutes * 60, segs: undefined });
      snack("还没开始走呢，先点「开始」");
      return;
    }
    remember(secs);
    keep({ ...saved, end: null, left: saved.minutes * 60, segs: undefined });
    snack(minutes < LEAST ? `只走了 ${minutes} 分钟，不够 ${LEAST} 分钟，不算一个番茄哦；时长记下了` : `提前结束，记下 ${minutes} 分钟`);
  };

  const tasks = useMemo(() => board.next().slice(0, 80), [board]);
  const sessions = board.extrasOf("focus");
  const recent = [...sessions].sort((a, b) => b.started_at - a.started_at);
  const today = board.now.today;

  // 专注记录按当地日期归到一天，农田和月历都从这两张表里取数。不到 25 分钟的一节只算时长，
  // 不算一个番茄，也就不会种到田里（docs/ui/focus.md#番茄）。
  const counts = new Map<string, number>();
  const minutesOf = new Map<string, number>();
  for (const f of sessions) {
    const date = isoDate(new Date(f.started_at));
    if (f.minutes >= LEAST) counts.set(date, (counts.get(date) ?? 0) + 1);
    minutesOf.set(date, (minutesOf.get(date) ?? 0) + f.minutes);
  }

  const todayCount = counts.get(today) ?? 0;
  const todayMin = minutesOf.get(today) ?? 0;
  // 周一算一周的开头，和月历的排法一致。
  const weekStart = dayNumber(today) - ((new Date(today + "T00:00:00").getDay() + 6) % 7);
  let weekCount = 0;
  let weekMin = 0;
  for (const [date, n] of counts) {
    const d = dayNumber(date);
    if (d >= weekStart && d < weekStart + 7) {
      weekCount += n;
      weekMin += minutesOf.get(date) ?? 0;
    }
  }
  // 连着种到哪天：今天还没种就从昨天往回数，免得一睁眼就断了。
  let back = dayNumber(today);
  if (!counts.has(today)) back -= 1;
  let streak = 0;
  while (counts.has(dateOfDay(back))) {
    streak += 1;
    back -= 1;
  }

  const label = (id?: TaskId) => {
    const t = id && board.task(id);
    return t ? `${board.label(t)} ${t.title}` : "不关联事项";
  };

  return (
    <div className="focus">
      <div className={`focus-card${saved.phase === "break" ? " rest" : ""}`}>
        {/* 脸朝右，所以站在计时圈的左边往里看；跑起来就淡下去，位置留着不动。 */}
        <div className={`focus-mascot${running ? " away" : ""}`}>
          <Mascot name="tomato" size={126} />
        </div>

        <div className="focus-ring">
          <svg viewBox="0 0 120 120" aria-hidden>
            <circle cx="60" cy="60" r="52" className="track" />
            <circle cx="60" cy="60" r="52" className="arc" strokeDasharray={`${2 * Math.PI * 52}`} strokeDashoffset={`${2 * Math.PI * 52 * share}`} />
          </svg>
          <span className="focus-read">
            <b>{clock(shown)}</b>
            <small>{saved.phase === "break" ? "休息" : counting ? (running ? "正计时中" : "正计时") : finished ? "完成" : running ? "专注中" : "专注"}</small>
          </span>
        </div>

        <div className="focus-side">
          <div className="focus-modes">
            <button type="button" className={!counting ? "on" : undefined} onClick={() => swap("pomodoro")}>
              番茄计时
            </button>
            <button type="button" className={counting ? "on" : undefined} onClick={() => swap("count")}>
              正计时
            </button>
          </div>

          {counting ? (
            <p className="focus-note">从 0 往上走，点「结束」记下这一段</p>
          ) : (
            <div className="focus-lens">
              {LENGTHS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={!running && !finished && saved.phase === "work" && saved.minutes === m ? "on" : undefined}
                  onClick={() => pick(m)}
                >
                  {m} 分
                </button>
              ))}
            </div>
          )}

          <label className="focus-task">
            <span>在做</span>
            <select value={saved.task} onChange={(e) => setTask(e.target.value)}>
              <option value="">不关联事项</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {label(t.id)}
                </option>
              ))}
            </select>
          </label>

          <div className="focus-buttons">
            {counting ? (
              running ? (
                <>
                  <button type="button" className="focus-start" onClick={finish}>
                    <Icon of={Square} size={15} />
                    结束
                  </button>
                  <button type="button" className="focus-plain" aria-label="暂停" onClick={pause}>
                    <Icon of={Pause} size={17} />
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="focus-start" onClick={start}>
                    <Icon of={Play} size={18} />
                    {spent > 0 ? "接着来" : "开始"}
                  </button>
                  {spent > 0 && (
                    <button type="button" className="focus-stop" onClick={finish}>
                      <Icon of={Square} size={15} />
                      结束
                    </button>
                  )}
                </>
              )
            ) : running ? (
              <>
                <button type="button" className="focus-start" onClick={pause}>
                  <Icon of={Pause} size={18} />
                  暂停
                </button>
                <button type="button" className="focus-stop" onClick={stopEarly}>
                  <Icon of={Square} size={15} />
                  结束
                </button>
              </>
            ) : finished ? (
              <button type="button" className="focus-start" onClick={rest}>
                <Icon of={Coffee} size={18} />
                开始休息
              </button>
            ) : (
              <button type="button" className="focus-start" onClick={start} disabled={left <= 0}>
                <Icon of={Play} size={18} />
                {left === total ? "开始" : "接着来"}
              </button>
            )}
            <button type="button" className="focus-plain" aria-label="重来" onClick={reset}>
              <Icon of={RotateCcw} size={17} />
            </button>
            {saved.phase === "break" && (
              <button type="button" className="focus-plain" aria-label="跳过休息" title="跳过休息" onClick={skip}>
                <Icon of={SkipForward} size={17} />
              </button>
            )}
            {app === "desktop" && !inFocus && (
              <button type="button" className="focus-plain" aria-label="浮窗" title="浮窗：缩到屏幕右边也能看见" onClick={() => void showFocus()}>
                <Icon of={PictureInPicture2} size={17} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="focus-cols">
        <section className="focus-panel">
          <div className="focus-head">
            <b>最近的专注记录</b>
            <span>
              今天 {todayCount} 段 · {todayMin} 分钟
            </span>
          </div>
          {recent.length ? (
            <ul className="focus-log">
              {recent.slice(0, 12).map((f) => (
                <li key={f.id}>
                  <span className="focus-at">{when(f.started_at, today)}</span>
                  <span className="focus-what">{label(f.task_id)}</span>
                  <span className="focus-min">{f.minutes} 分钟</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="focus-none">还没有记录，先种一个番茄</p>
          )}
        </section>

        <section className="focus-panel">
          <div className="focus-head">
            <b>{day === today ? "今天的田" : dayText(day, today)}</b>
            <span>
              {counts.get(day) ?? 0} 个番茄 · {minutesOf.get(day) ?? 0} 分钟
            </span>
            <button type="button" className="focus-stat-btn" onClick={() => setStats(true)} title="全部专注的统计">
              数据
            </button>
            <button type="button" className="focus-back" onClick={() => setDay(today)} disabled={day === today}>
              回到今天
            </button>
          </div>

          <Farm count={counts.get(day) ?? 0} seed={day} />
          {/* 这一整个月摆在田下面：一眼看到这个月哪几天种过，点一格就把田挪到那周。 */}
          <div className="farm-month-wrap">
            <span className="farm-month-cap">{Number(today.slice(5, 7))} 月</span>
            <FarmMonth today={today} day={day} counts={counts} onPick={setDay} />
          </div>

          <div className="focus-stats">
            <div className="focus-stat">
              <b>{todayCount}</b>
              <span>今天次数</span>
            </div>
            <div className="focus-stat">
              <b>
                {todayMin}
                <em>分钟</em>
              </b>
              <span>今天时长</span>
            </div>
            <div className="focus-stat">
              <b>{weekCount}</b>
              <span>本周次数</span>
            </div>
            <div className="focus-stat">
              <b>
                {weekMin}
                <em>分钟</em>
              </b>
              <span>本周时长</span>
            </div>
            <div className="focus-stat">
              <b>{streak}</b>
              <span>连续种植天数</span>
            </div>
          </div>
        </section>
      </div>

      {stats && <FocusStats onClose={() => setStats(false)} />}
    </div>
  );
}
