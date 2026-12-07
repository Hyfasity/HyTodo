// The dashboard (docs/ui.md#仪表盘): the minute, the hour, the day and the month running out at a glance,
// what was done lately, what is to do now, and where the open work sits. Made of what the board already
// has, so it tells the same story as the calendar: nothing is kept for it alone.

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ordered } from "../domain/anniversary";
import { useSession, useView } from "../session";
import { doneByDay, dueBetween, overdue } from "../domain/calendar";
import { day } from "../domain/dates";
import { QUADRANTS, QUADRANT_NAMES, quadrantOf } from "../domain/quadrant";
import { Icon } from "../ui/icons";
import { useTaskActions } from "./actions";
import { folderHex } from "./folder-look";
import { useSelection } from "./nav";
import { TaskRow } from "./rows";

/** `2026-11-30` for a `Date`. */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** 一页放得下的「现在能做的」：四行四列，再多就翻页——仪表盘是拿来看一眼的，不是拿来的翻清单
 * （docs/ui.md#仪表盘）。 */
const PER_PAGE = 16;

/** How much of it has gone, 0–1. */
const share = (part: number, whole: number) => (whole <= 0 ? 0 : Math.min(1, Math.max(0, part / whole)));

/** `早上好` and the like, by the hour: what the greeting in the clock card says. */
const greeting = (hour: number) =>
  hour < 5 ? "还没睡呀" : hour < 11 ? "早上好" : hour < 13 ? "中午好" : hour < 18 ? "下午好" : hour < 23 ? "晚上好" : "还没睡呀";

/** How much of each has gone, 0–1: the four rings, out to in, and the four figures the legend keeps.
 * 外圈是分钟：每秒走 1/60 圈，看得见在动，又不会像秒针那样疯转；往里依次是小时、天、月。
 * The year is too slow to be seen turning at all, so it is a figure only; each keeps a colour of its
 * own so that what is left of them reads apart at a glance (`--dash-year` and the rest in base.css,
 * the same in both themes; the minute had none and gets its own in dashboard.css). */
function progress(now: Date) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const first = new Date(y, 0, 1).getTime();
  const next = new Date(y + 1, 0, 1).getTime();
  const monthFrom = new Date(y, m, 1).getTime();
  const monthTo = new Date(y, m + 1, 1).getTime();
  const dayFrom = new Date(y, m, now.getDate()).getTime();
  const dayTo = dayFrom + 86_400_000;
  const hourFrom = new Date(y, m, now.getDate(), now.getHours()).getTime();
  const minuteFrom = hourFrom + now.getMinutes() * 60_000;
  const at = {
    year: share(now.getTime() - first, next - first),
    month: share(now.getTime() - monthFrom, monthTo - monthFrom),
    day: share(now.getTime() - dayFrom, dayTo - dayFrom),
    hour: share(now.getTime() - hourFrom, 3_600_000),
    minute: share(now.getTime() - minuteFrom, 60_000),
  };
  return {
    rings: [
      { key: "minute", at: at.minute, ring: "var(--dash-minute)" },
      { key: "hour", at: at.hour, ring: "var(--dash-hour)" },
      { key: "day", at: at.day, ring: "var(--dash-day)" },
      { key: "month", at: at.month, ring: "var(--dash-month)" },
    ],
    legend: [
      { key: "year", label: "今年", at: at.year, ring: "var(--dash-year)" },
      { key: "month", label: "本月", at: at.month, ring: "var(--dash-month)" },
      { key: "day", label: "今天", at: at.day, ring: "var(--dash-day)" },
      { key: "hour", label: "这一小时", at: at.hour, ring: "var(--dash-hour)" },
    ],
  };
}

/** A ring: the whole of it faint, and how much has gone of it solid, from the top, clockwise. */
function Ring({ r, at, width, color, faint }: { r: number; at: number; width: number; color: string; faint: string }) {
  const around = 2 * Math.PI * r;
  return (
    <>
      <circle cx="90" cy="90" r={r} fill="none" stroke={faint} strokeWidth={width} />
      <circle
        cx="90"
        cy="90"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={`${around * at} ${around}`}
        transform="rotate(-90 90 90)"
      />
    </>
  );
}

/** The rings, ticking each second: what is left of the minute, the hour, the day and the month, out to
 * in, with the time running in the middle. It keeps its own clock, read once a second and lined up with
 * the whole second, since the minute's ring steps 1/60 of a turn each time — and the step is a step:
 * the rings jump, the way a clock's hands do, instead of sweeping round. */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // 先对齐到整秒，再一秒一跳：每一跳都落在整秒上。
    let timer = 0;
    const tick = () => {
      const at = new Date();
      setNow(at);
      timer = window.setTimeout(tick, 1000 - at.getMilliseconds());
    };
    timer = window.setTimeout(tick, 1000 - new Date().getMilliseconds());
    return () => clearTimeout(timer);
  }, []);
  const { rings, legend } = progress(now);
  const year = now.getFullYear();
  const dayNumber = Math.floor((now.getTime() - new Date(year, 0, 1).getTime()) / 86_400_000) + 1;
  const daysInYear = Math.round((new Date(year + 1, 0, 1).getTime() - new Date(year, 0, 1).getTime()) / 86_400_000);
  return (
    <section className="dash-clock">
      <div className="dash-ring-wrap">
        <svg viewBox="0 0 180 180" className="dash-ring-svg" aria-hidden>
          <Ring r={82} at={rings[0].at} width={6} color={rings[0].ring} faint="var(--surface-high)" />
          <Ring r={70} at={rings[1].at} width={6} color={rings[1].ring} faint="var(--surface-high)" />
          <Ring r={58} at={rings[2].at} width={6} color={rings[2].ring} faint="var(--surface-high)" />
          <Ring r={46} at={rings[3].at} width={6} color={rings[3].ring} faint="var(--surface-high)" />
        </svg>
        <div className="dash-ring-mid">
          <strong>
            {String(now.getHours()).padStart(2, "0")}:{String(now.getMinutes()).padStart(2, "0")}
            <em>{String(now.getSeconds()).padStart(2, "0")}</em>
          </strong>
          <span>
            {now.getMonth() + 1} 月 {now.getDate()} 日
          </span>
        </div>
      </div>
      {/* 第几天不进圆心：最里面那圈本来就不宽，多一行字就压在环上了。 */}
      <p className="dash-year-day">
        第 {dayNumber} 天 / {daysInYear}
      </p>
      <ul className="dash-legend">
        {legend.map((r) => (
          <li key={r.key}>
            <span>
              <i style={{ background: r.ring }} />
              {r.label}
            </span>
            <b>{Math.round(r.at * 100)}%</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Dashboard({ now }: { now: Date }) {
  const { board } = useView();
  const { user } = useSession();
  const actions = useTaskActions();
  const { selected } = useSelection();
  const today = board.now.today;
  const done = doneByDay(board);
  const dueToday = dueBetween(board, today, today).get(today) ?? [];
  const late = overdue(board, today);
  const didToday = done.get(today) ?? [];
  // 四象限：星标算重要，逾期或今天到期算紧急。只数没做完的，和上面几张卡是同一批事；判断在
  // domain/quadrant.ts，“接下来”的筛选用的也是它。
  const openTasks = board.snapshot.tasks.filter((t) => t.done_at === null && board.mine(t));
  const quads = QUADRANTS.map((key) => ({
    key,
    name: QUADRANT_NAMES[key],
    n: openTasks.filter((t) => quadrantOf(t, now) === key).length,
  }));
  // 四格之和：圆心里那个「还没做完的，一共多少条」，和四格用的是同一批事。
  const quadTotal = quads.reduce((n, q) => n + q.n, 0);
  // The last fortnight, oldest first, with how much was done each day.
  const [span] = useState(14);
  /** 「现在能做的」翻到第几页：0 是第一页。 */
  const [page, setPage] = useState(0);
  const base = day(today);
  const recent = Array.from({ length: span }, (_, i) => {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - (span - 1 - i));
    const key = iso(d);
    return { key, date: d, n: (done.get(key) ?? []).length };
  });
  const most = Math.max(3, ...recent.map((d) => d.n));
  // 现在能做的：一页 16 项，四行四列，剩下的翻页看。
  const next = board.next();
  const pages = Math.max(1, Math.ceil(next.length / PER_PAGE));
  const pageAt = Math.min(page, pages - 1);
  const ready = next.slice(pageAt * PER_PAGE, pageAt * PER_PAGE + PER_PAGE);
  // 倒数日只放还在等的：正数的那些（出生多少天、在一起多久）归「重要日期」的正数那一块，
  // 混在这里就成了「倒数日」里写着「696 天了」（docs/ui/dates.md）。
  const days = ordered(board.extrasOf("anniversary"), today)
    .filter(({ a, at }) => a.mode !== "elapsed" && !at.up)
    .slice(0, 5);
  // Open work by the folder it sits in, the fullest first: a folder's own tasks, not those of the
  // folders inside it, which are counted as theirs; the root's as what sits in no folder at all.
  const byFolder = board
    .folderTree()
    .map((id) => ({ id, name: board.folderName(id), open: board.contents(id).filter((t) => t.done_at === null).length, hex: folderHex(board, id) }))
    .filter((f) => f.open > 0)
    .sort((a, b) => b.open - a.open)
    .slice(0, 6);
  const widest = Math.max(1, ...byFolder.map((f) => f.open));

  return (
    <div className="dash">
      <p className="dash-hey">
        <b>{greeting(now.getHours())}，{user?.display_name ?? ""}</b>
        <small>{board.next().length ? `现在能做的 ${board.next().length} 项` : "没有卡着的事了"}</small>
      </p>
      <div className="dash-main">
        <Clock />

        <div className="dash-right">
          <section className="dash-stats">
            <div className="dash-stat-row">
              <div className="dash-stat">
                <span>今天到期</span>
                <b>{dueToday.length}</b>
              </div>
              <div className="dash-stat">
                <span>今天完成</span>
                <b>{didToday.length}</b>
              </div>
              <div className={`dash-stat${late.length ? " late" : ""}`}>
                <span>逾期</span>
                <b>{late.length}</b>
              </div>
              <div className="dash-stat">
                <span>可开做</span>
                <b>{board.next().length}</b>
              </div>
              <div className="dash-stat">
                <span>近 {span} 天完成</span>
                <b>{recent.reduce((n, d) => n + d.n, 0)}</b>
              </div>
            </div>
            <div className="dash-quad">
              {quads.map((q) => (
                <Link key={q.key} href="/" className={`dash-quad-cell ${q.key}`}>
                  <span>{q.name}</span>
                  <b>{q.n}</b>
                </Link>
              ))}
              {/* 压在四格交界正中的圆心：一眼看见总数，四块也才像拼成的一整块。 */}
              <div className="dash-quad-core" aria-hidden>
                <b>{quadTotal}</b>
                <small>未完成</small>
              </div>
            </div>
          </section>

          <div className="dash-pair">
            <section className="dash-card dash-trend">
              <h2>近 {span} 天</h2>
              <div className="dash-bars">
                {recent.map((d) => (
                  <div key={d.key} className={`dash-bar${d.key === today ? " on" : ""}`} title={`${d.key} · 完成 ${d.n} 项`}>
                    {/* 开方压一下量级：一天做 1 件和 6 件不该差六倍高，差三倍就够了——矮的那几根也看得见。 */}
                    <i style={{ height: d.n ? `${Math.sqrt(d.n / most) * 100}%` : 0 }} />
                  </div>
                ))}
              </div>
              <div className="dash-ends">
                <span>{recent[0].key.slice(5)}</span>
                <span>今天</span>
              </div>
            </section>

            <section className="dash-card dash-split-card">
              <h2>还没做完的，都在哪</h2>
              {byFolder.length === 0 ? (
                <p className="dash-empty">一个都没剩下。</p>
              ) : (
                <ul className="dash-split">
                  {byFolder.map((f) => (
                    <li key={f.id ?? "root"}>
                      <span className="dash-split-name">{f.name}</span>
                      <span className="dash-split-track">
                        <i style={{ width: `${(f.open / widest) * 100}%`, background: f.hex ?? "var(--primary)" }} />
                      </span>
                      <b>{f.open}</b>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </div>

      <section className="dash-card dash-days">
        <h2>倒数日</h2>
        {days.length === 0 ? (
          <p className="dash-empty">还没有记下的日子。在「重要日期」里写一个：生日、纪念日，或者她已经来了多少天。</p>
        ) : (
          <ul className="dash-day-list">
            {days.map(({ a, at }) => (
              <li key={a.id}>
                <Link href="/dates">{a.title}</Link>
                <b>{at.days}</b>
                <small>{at.days === 0 ? "今天" : "天后"}</small>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="dash-card dash-rows-card">
        <div className="dash-rows-head">
          <h2>现在能做的</h2>
          {pages > 1 && (
            <span className="dash-pager">
              <button type="button" aria-label="上一页" disabled={pageAt === 0} onClick={() => setPage(pageAt - 1)}>
                <Icon of={ChevronLeft} size={14} />
              </button>
              <small>
                {pageAt + 1}/{pages}
              </small>
              <button type="button" aria-label="下一页" disabled={pageAt >= pages - 1} onClick={() => setPage(pageAt + 1)}>
                <Icon of={ChevronRight} size={14} />
              </button>
            </span>
          )}
        </div>
        {ready.length === 0 ? (
          <p className="dash-empty">没有可开做的了。要么都做完了，要么都还等着前面的事。</p>
        ) : (
          <div className="dash-rows">
            {ready.map((t) => (
              <TaskRow key={t.id} task={t} board={board} now={now} path selected={selected === t.id} actions={actions} />
            ))}
          </div>
        )}
        {pages > 1 && (
          <p className="dash-hurry">
            加油消灭这些欠下的任务！{next.length - (pageAt + 1) * PER_PAGE > 0 && `后面还有 ${next.length - (pageAt + 1) * PER_PAGE} 项`}
          </p>
        )}
      </section>
    </div>
  );
}
