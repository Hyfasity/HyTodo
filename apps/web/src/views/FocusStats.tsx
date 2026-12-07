// The figures of the pomodoro (docs/ui/focus.md#数据), after TickTick's: four numbers up top, the last
// thirty days, the hours of the day, three months of small squares, what was worked on, and the latest
// stretches. Everything is drawn with divs and CSS, so the theme's colours carry over as they are.

import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import type { Extra } from "../api/types/Extra";
import { dateOfDay, dayNumber } from "../domain/anniversary";
import { day, isoDate } from "../domain/dates";
import { LEAST } from "../domain/pomodoro";
import { useView } from "../session";
import { Icon } from "../ui/icons";
// Brought in here as the graph brings in its own, so the page that shows this needs no other change.
import "../styles/focus-stats.css";

type Run = Extract<Extra, { kind: "focus" }>;

/** A day's worth: how many stretches, and how long they ran. */
interface Day {
  date: string;
  count: number;
  minutes: number;
}

/** The hours the figure covers: a stretch at 2 in the morning is real, but too few to chart beside the
 * working day, and an empty morning says nothing (docs/ui/focus.md#数据). */
const HOURS = Array.from({ length: 16 }, (_, i) => i + 8);

const pad = (n: number) => String(n).padStart(2, "0");

/** `12/01`. */
const md = (date: string) => `${Number(date.slice(5, 7))}/${pad(Number(date.slice(8, 10)))}`;

/** `12/01 14:20`, on this device's clock. */
function stamp(ms: number) {
  const d = new Date(ms);
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** `5 小时` for an afternoon's worth, `1 小时 25 分` for a part of one, `40 分钟` for less than one. */
const long = (min: number) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} 分钟`;
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
};

/** The colour a day gets, by how many stretches it holds: 0 is the empty square, five or more the deepest. */
const level = (n: number) => Math.min(5, Math.max(0, n));

/** One month of cells, Monday first; `null` is the gap before its first day and after its last. */
function monthCells(y: number, m: number) {
  const first = isoDate(new Date(y, m - 1, 1));
  const lead = (dayNumber(first) + 3) % 7;
  const length = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length }, (_, i) => isoDate(new Date(y, m - 1, i + 1))),
  ];
  while (cells.length % 7) cells.push(null);
  return { label: `${m} 月`, cells };
}

export function FocusStats({ onClose }: { onClose(): void }) {
  const { board } = useView();
  const today = board.now.today;
  const runs = board.extrasOf("focus");

  // The page under the dialog stays where it was: no scrolling along behind it.
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, []);

  // Esc closes it, unless something inside has taken the key already.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [onClose]);

  const total = runs.filter((r) => r.minutes >= LEAST).length;
  const minutes = runs.reduce((n, r) => n + r.minutes, 0);

  // Grouped twice over: by the day it began, for the chart and the squares, and by the hour, for the
  // figure of the working day. Both on this device's clock, as it was run. A stretch too short to be a
  // tomato still counts for the minutes, not for the squares (docs/ui/focus.md#番茄).
  const byDate = new Map<string, Day>();
  const byHour = new Map<number, number>();
  for (const r of runs) {
    const at = new Date(r.started_at);
    const date = isoDate(at);
    const d = byDate.get(date) ?? { date, count: 0, minutes: 0 };
    if (r.minutes >= LEAST) d.count += 1;
    d.minutes += r.minutes;
    byDate.set(date, d);
    byHour.set(at.getHours(), (byHour.get(at.getHours()) ?? 0) + r.minutes);
  }

  const days = byDate.size;
  const last30 = Array.from({ length: 30 }, (_, i): Day => {
    const date = dateOfDay(dayNumber(today) - 29 + i);
    return byDate.get(date) ?? { date, count: 0, minutes: 0 };
  });

  const hourTop = Math.max(0, ...HOURS.map((h) => byHour.get(h) ?? 0));
  const bestHour = HOURS.reduce((best, h) => ((byHour.get(h) ?? 0) > (byHour.get(best) ?? 0) ? h : best), HOURS[0]);

  const taskOf = (r: Run) => (r.task_id ? board.task(r.task_id)?.title : undefined);

  // What it was, by the folder its task is in: a stretch for a task counts for that folder, and one
  // with no task — or in the root, where nothing says what it was — is left out of this figure
  // (docs/ui/focus.md#数据).
  const folderOf = (r: Run) => {
    const task = r.task_id ? board.task(r.task_id) : undefined;
    const folder = task?.folder_id ? board.folder(task.folder_id) : undefined;
    return folder ? board.place(folder.id) : null;
  };

  const groups = new Map<string, { name: string; count: number; minutes: number }>();
  for (const r of runs) {
    const name = folderOf(r);
    if (!name) continue;
    const g = groups.get(name) ?? { name, count: 0, minutes: 0 };
    g.count += 1;
    g.minutes += r.minutes;
    groups.set(name, g);
  }
  const top = [...groups.values()].sort((a, b) => b.minutes - a.minutes).slice(0, 6);
  const topMax = Math.max(1, top[0]?.minutes ?? 1);

  const latest = [...runs].sort((a, b) => b.started_at - a.started_at).slice(0, 8);

  // Six months back from this one, oldest on the left.
  const base = day(today);
  const months = Array.from({ length: 6 }, (_, i) => {
    const m = new Date(base.getFullYear(), base.getMonth() - 5 + i, 1);
    const built = monthCells(m.getFullYear(), m.getMonth() + 1);
    return m.getFullYear() === base.getFullYear() ? built : { ...built, label: `${m.getFullYear()} 年 ${built.label}` };
  });

  return (
    <div className="fs-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fs-panel" role="dialog" aria-modal="true" aria-label="专注数据">
        <header className="fs-head">
          <h2>专注数据</h2>
          <button className="fs-close" type="button" onClick={onClose} aria-label="关闭">
            <Icon of={X} size={18} />
          </button>
        </header>
        {total === 0 ? (
          <div className="fs-empty">
            <span className="fs-tomato" aria-hidden />
            <p>还没有专注记录。去计时吧，第一颗番茄就有了。</p>
          </div>
        ) : (
          <div className="fs-body">
            <div className="fs-stats">
              <div className="fs-stat">
                <b>{total}</b>
                <span>累计番茄</span>
              </div>
              <div className="fs-stat">
                <b>
                  {Math.floor(minutes / 60)} 小时 {minutes % 60} 分
                </b>
                <span>累计专注</span>
              </div>
              <div className="fs-stat">
                <b>{days}</b>
                <span>专注天数</span>
              </div>
              <div className="fs-stat">
                <b>{(total / Math.max(1, days)).toFixed(1)}</b>
                <span>日均番茄</span>
              </div>
            </div>

            <Card title="近 30 天" note={`共 ${last30.reduce((n, d) => n + d.count, 0)} 个`}>
              <Bars days={last30} today={today} />
            </Card>

            <Card title="一天里的专注" note={hourTop ? `最专注 ${pad(bestHour)}:00–${pad(bestHour + 1)}:00` : "8 点以后还没有"}>
              <Hours minutes={byHour} top={hourTop} best={bestHour} />
            </Card>

            <Card title="近 6 个月" note="颜色越深，番茄越多">
              <div className="fs-heat">
                {months.map((m) => (
                  <div key={m.label} className="fs-month">
                    <b>{m.label}</b>
                    <div className="fs-grid">
                      {m.cells.map((date, i) =>
                        date === null ? (
                          <span key={`blank${i}`} className="fs-cell blank" />
                        ) : (
                          <span
                            key={date}
                            className={`fs-cell lv${level(byDate.get(date)?.count ?? 0)}`}
                            title={`${md(date)} · ${byDate.get(date)?.count ?? 0} 个`}
                          />
                        ),
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="fs-legend">
                <span>少</span>
                {[0, 1, 2, 3, 4, 5].map((lv) => (
                  <span key={lv} className={`fs-cell lv${lv}`} />
                ))}
                <span>多</span>
              </div>
            </Card>

            <Card title="常做的事" note="按文件夹">
              {top.length ? (
                <div className="fs-rows">
                  {top.map((g) => (
                    <div key={g.name} className="fs-row">
                      <span className="fs-row-name" title={g.name}>
                        {g.name}
                      </span>
                      <span className="fs-meter">
                        <i style={{ width: `${(g.minutes / topMax) * 100}%` }} />
                      </span>
                      <span className="fs-row-meta">
                        {g.count} 次 · {long(g.minutes)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="fs-none">番茄都还没落到文件夹里：把「在做」选成某个文件夹下的事项，这里就按文件夹算。</p>
              )}
            </Card>

            <Card title="最近记录" note={`最近 ${latest.length} 条`}>
              <ul className="fs-recent">
                {latest.map((r) => {
                  // 名字和标签都有的才分开写，省得一行里重复两遍。
                  const name = taskOf(r)?.trim() || r.label?.trim() || "番茄计时";
                  const tag = r.label?.trim() && r.label.trim() !== name ? r.label.trim() : null;
                  return (
                    <li key={r.id}>
                      <span className="fs-when">{stamp(r.started_at)}</span>
                      <span className="fs-sep">·</span>
                      <span className="fs-what">{name}</span>
                      <span className="fs-sep">·</span>
                      <span className="fs-long">{r.minutes} 分钟</span>
                      {tag && (
                        <>
                          <span className="fs-sep">·</span>
                          <span className="fs-tag">{tag}</span>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

/** One block of the page, its name and a word about it on one line. */
function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="fs-card">
      <header className="fs-card-head">
        <h3>{title}</h3>
        {note && <span>{note}</span>}
      </header>
      {children}
    </section>
  );
}

/** The last thirty days, a bar a day: the tallest fills the box, today in the accent, the rest lighter.
 * The days with nothing keep a hairline, so the row reads as a month and not as a gap. */
function Bars({ days, today }: { days: Day[]; today: string }) {
  const top = Math.max(1, ...days.map((d) => d.count));
  return (
    <>
      <div className="fs-bars">
        {days.map((d) => (
          <div key={d.date} className="fs-col">
            <span className="fs-tip">
              {md(d.date)} · {d.count} 个 · {d.minutes} 分钟
            </span>
            {/* 今天是实色的一根，哪怕还是 0，也是这一个月里「此刻」的位置。 */}
            <i
              className={d.date === today ? "fs-bar on" : d.count === 0 ? "fs-bar zero" : "fs-bar"}
              style={{ height: `${(d.count / top) * 100}%` }}
            />
          </div>
        ))}
      </div>
      <div className="fs-axis">
        <span>{md(days[0].date)}</span>
        <span>{md(days[15].date)}</span>
        <span>{md(days[29].date)}</span>
      </div>
    </>
  );
}

/** The hours a working day is worked in, a bar an hour; the busiest one in the accent. */
function Hours({ minutes, top, best }: { minutes: Map<number, number>; top: number; best: number }) {
  return (
    <div className="fs-hours">
      {HOURS.map((h) => {
        const m = minutes.get(h) ?? 0;
        return (
          <div key={h} className={top > 0 && h === best ? "fs-hour peak" : "fs-hour"}>
            <i style={{ height: `${top > 0 ? (m / top) * 100 : 0}%` }} />
            <b>{h}</b>
          </div>
        );
      })}
    </div>
  );
}
