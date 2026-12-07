// The calendar's time grid (docs/ui/calendar.md): a week by the hour, what is due in half-hour cells and
// what is due on a day alone above them; a tap on an empty cell picks it to add to, a drag of a block's
// edge moves where it starts or ends. 8:00 to 24:00 shows unless the range is set otherwise
// (time-range.ts): the same hours are drawn, the viewport just clips the rest.

import { Plus } from "lucide-react";
import { type ComponentProps, type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { Task } from "../api/types/Task";
import { completionKey, lastKey } from "../domain/apply";
import { lateness } from "../domain/calendar";
import { rgbOf, roles } from "../domain/color";
import { day, isoTime } from "../domain/dates";
import { type Block, LEAST, arrange, clockOf, firstLook, isPoint, minutesOf, opensAt, slotTime, spanOf, weekBlocks } from "../domain/timegrid";
import { dueWithDefaults } from "../remind-settings";
import { useCommit, useUndo, useView } from "../session";
import { useTimeRange } from "../time-range";
import { Modal, useFeedback } from "../ui/feedback";
import { useWide } from "../ui/hooks";
import { Icon } from "../ui/icons";
import { ContextMenu } from "../ui/menu";
import { useTaskActions } from "./actions";
import { DayNote, daySpoken, useHolidayMarks } from "./daynote";
import { WEEKDAYS } from "./due";
import { calendarHex } from "./folder-look";
import { useSelection } from "./nav";
import { Occurrence, type RowActions, TaskRow, useTaskMenu } from "./rows";

/** How narrow a block may be beside others in its cell, and the room around each. */
const MIN_BLOCK = 50;
const AROUND = 4;

/** Dragging an edge moves it by this many minutes at a time. */
const STEP = 15;

/** Hour labels this close to now, in minutes, make way for its time. */
const NEAR_NOW = 20;

/** A block's key among a day's. */
export const keyOf = (b: Block) => (b.record ? `record ${completionKey(b.record)}` : `${b.later ? "later" : "task"} ${b.task.id}`);

/** Where a block goes: from `top` to `bottom`, in minutes from midnight, `i`th of `k` side by side. */
const place = (top: number, bottom: number, i: number, k: number): CSSProperties => ({
  top: `calc(${top} / 60 * var(--hour) + 1px)`,
  height: `calc(${bottom - top} / 60 * var(--hour) - 2px)`,
  left: `calc(${i} * 100% / ${k} + ${AROUND / 2}px)`,
  width: `calc(100% / ${k} - ${AROUND}px)`,
});

/** Where a point goes: the minute it marks, `i`th of `k` side by side. Its line is drawn across the
 * column and its title on it, so it has no height of its own. */
const pointAt = (top: number, i: number, k: number): CSSProperties => ({
  top: `calc(${top} / 60 * var(--hour) + 1px)`,
  left: `calc(${i} * 100% / ${k} + ${AROUND / 2}px)`,
  width: `calc(100% / ${k} - ${AROUND}px)`,
});

/** `11月25日 周三` */
const dayName = (date: string) => {
  const d = day(date);
  return `${d.getMonth() + 1}月${d.getDate()}日 周${WEEKDAYS[(d.getDay() + 6) % 7]}`;
};

/** The blocks of a cell whose edges were dragged, and the times it shows meanwhile. */
type Ghost = { key: string; top: number; bottom: number };

/** The week of `days`, `picked` among them; `at`, the half hour picked on it to add to. `onPick` picks a
 * day, with a time the half hour from it, or none. */
export function TimeGrid({
  days,
  today,
  picked,
  at,
  now,
  onPick,
}: {
  days: string[];
  today: string;
  picked: string;
  at: string | null;
  now: Date;
  onPick(date: string, time?: string): void;
}) {
  const { board } = useView();
  const commit = useCommit();
  const undo = useUndo();
  const { snack } = useFeedback();
  const wide = useWide();
  const marks = useHolidayMarks();
  const actions = useTaskActions();
  const { selected } = useSelection();
  const week = weekBlocks(board, days, now);
  // 看得见的那一段：列仍是一整天高，只是整条上移到这里，外面这一段裁掉（styles/dates.css 的 .tg-body）。
  const [range] = useTimeRange();
  const rangeFrom = range.from * 60;
  const rangeTo = range.to * 60;
  const [cell, setCell] = useState<{ date: string; top: number; bottom: number; keys: string[] } | null>(null);
  const [allDay, setAllDay] = useState(false);
  /** 点空白处选中的那半格上的加号点了：在这儿新建一件事。 */
  const [adding, setAdding] = useState<{ date: string; time: string } | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  // A drag is no click: it opens nothing.
  const dragged = useRef(false);
  // How many blocks a cell has room for side by side.
  const cols = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(1);
  useLayoutEffect(() => {
    const el = cols.current!;
    const measured = new ResizeObserver(() => setRoom(Math.max(1, Math.floor(el.clientWidth / 7 / (MIN_BLOCK + AROUND)))));
    measured.observe(el);
    return () => measured.disconnect();
  }, []);
  // Opened, and on to another week, at a time worth seeing, below the days that stay on top.
  const head = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const first = days[0];
  useLayoutEffect(() => {
    // Below the days and what stays on top over them.
    mark.current!.style.scrollMarginTop = `${head.current!.offsetHeight + parseFloat(getComputedStyle(head.current!).top)}px`;
    mark.current!.scrollIntoView({ block: "start" });
  }, [first]);
  const minutes = now.getHours() * 60 + now.getMinutes();
  // 打开的时候滚到哪儿看：这一周按「现在」往前一个半小时，别的周按头一件事往前一小时；都不早过露的那一段。
  const open = Math.min(rangeTo, Math.max(rangeFrom, opensAt(week, now, today)));
  const thisWeek = days.includes(today);
  const fits = wide ? 3 : 2;
  // Opening a task from the panel closes it.
  const fromPanel: RowActions = { ...actions, open: (t) => (setCell(null), actions.open(t)) };
  // Gone with the week it is in, or once nothing is left in it.
  const inCell = cell ? cell.keys.map((key) => week.get(cell.date)?.find((b) => keyOf(b) === key)).filter((b): b is Block => b !== undefined) : [];
  if (cell && !inCell.length) setCell(null);
  // A block's menu and the picker it opens send their clicks to the day too, by React's tree.
  const onDay = (e: React.MouseEvent) => e.currentTarget.contains(e.target as Node);

  /** Drags `b`'s edge to move where it starts or ends: the top is its start time, the bottom the time it
   * is due (docs/ui/calendar.md). */
  const resize = (b: Block, edge: "top" | "bottom") => (e: React.PointerEvent<HTMLElement>) => {
    const handle = e.currentTarget;
    const col = handle.closest<HTMLElement>(".tg-col");
    const task = board.task(b.task.id);
    if (e.button !== 0 || b.later || b.record || b.look === "done" || b.look === "dropped" || !col || !task?.due?.time) return;
    // Starting on another day, its top edge would move the start date too.
    if (edge === "top" && task.start !== null && task.start !== task.due.date) return;
    e.preventDefault();
    e.stopPropagation();
    const { top, bottom } = spanOf(b);
    // The time it is due ends it, so the top cannot pass it either.
    const due = minutesOf(task.due.time);
    const rect = col.getBoundingClientRect();
    // 列还是一整天高（只是看着被剪掉了外面那几小时），所以照旧按 rect 从 0 点换算；拖出看得见的这一段就停在边上，
    // 不然块会掉进看不见的那一段里去。
    const snap = (y: number) =>
      Math.round(Math.max(rangeFrom, Math.min(rangeTo - STEP, ((y - rect.top) / rect.height) * 24 * 60)) / STEP) * STEP;
    const key = keyOf(b);
    let next = { top, bottom };
    dragged.current = false;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const minute = snap(ev.clientY);
      // Its top is its start: the block then runs to the time it is due, which is its end.
      next = edge === "top" ? { top: Math.max(0, Math.min(minute, due - STEP)), bottom: due } : { top, bottom: Math.max(minute, top + STEP) };
      dragged.current = next.top !== top || next.bottom !== bottom;
      setGhost({ key, ...next });
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", cancel);
      if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      setGhost(null);
    };
    const up = () => {
      stop();
      if (next.top === top && next.bottom === bottom) return;
      const [start, end] = [clockOf(next.top), clockOf(next.bottom)];
      const change =
        edge === "top"
          ? task.start && start === task.start_time
            ? null
            : { op: "task.update" as const, id: task.id, start: task.start ?? task.due!.date, start_time: start }
          : end === task.due!.time
            ? null
            : { op: "task.update" as const, id: task.id, due: { ...task.due!, time: end } };
      const r = change && commit([change]);
      if (r) snack({ text: `改到 ${start}–${end}`, action: "撤销", onAction: () => undo(r.id) });
    };
    // Nothing moved, nothing changed; the click that follows opens it as usual.
    const cancel = () => (stop(), (dragged.current = false));
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", cancel);
  };

  /** Drags `b` itself to move it whole: its start and the time it is due move by the same minutes, so
   * a task due 9:00–10:30 dragged down half an hour is due 9:30–11:00. A point is its one time. */
  const shift = (b: Block) => (e: React.PointerEvent<HTMLElement>) => {
    const handle = e.currentTarget;
    const col = handle.closest<HTMLElement>(".tg-col");
    const task = board.task(b.task.id);
    if (e.button !== 0 || e.pointerType === "touch" || b.later || b.record || b.look === "done" || b.look === "dropped" || !col || !task) return;
    const point = isPoint(b);
    const { top, bottom } = spanOf(b);
    const rect = col.getBoundingClientRect();
    const key = keyOf(b);
    // Moved by what the pointer moved, in quarter hours: one starting at 9:07 keeps its seven minutes.
    const per = rect.height / (24 * 60);
    let next = { top, bottom };
    let moved = false;
    dragged.current = false;
    const down = e.clientY;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - down) < 3) return;
      const step = Math.round((ev.clientY - down) / per / STEP) * STEP;
      // Inside the hours the grid shows, and not over midnight.
      const by = Math.max(rangeFrom - top, Math.min(rangeTo - bottom, step));
      next = { top: top + by, bottom: bottom + by };
      moved = next.top !== top || next.bottom !== bottom;
      dragged.current = moved;
      setGhost({ key, ...next });
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", cancel);
      if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      setGhost(null);
    };
    const up = () => {
      stop();
      if (!moved) return;
      const [start, end] = [clockOf(next.top), clockOf(next.bottom)];
      // What it marks: the time it is due, unless the start is the only time it has.
      const change = !point
        ? { op: "task.update" as const, id: task.id, start_time: start, due: { ...task.due!, time: end } }
        : task.due?.time
          ? { op: "task.update" as const, id: task.id, due: { ...task.due, time: start } }
          : { op: "task.update" as const, id: task.id, start_time: start };
      const r = commit([change]);
      if (r) snack({ text: `改到 ${point ? start : `${start}–${end}`}`, action: "撤销", onAction: () => undo(r.id) });
    };
    // Nothing moved, nothing changed; the click that follows opens it as usual.
    const cancel = () => (stop(), (dragged.current = false));
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", cancel);
  };

  // Only a block's own opening is a click: that of one just dragged is not.
  const opened = (t: Task) => (dragged.current ? (dragged.current = false) : actions.open(t));
  const blockActions: RowActions = { ...actions, open: opened };
  // Its folder's colour, as the month with titles has it: one of the folder's own or of the nearest above
  // it that has one, so that a week reads as the folders it is made of (docs/ui/calendar.md).
  const tintOf = (task: Task): FolderTint | undefined => {
    const hex = calendarHex(board, task.folder_id);
    return hex ? { ...roles(hex), rgb: rgbOf(hex).join(",") } : undefined;
  };
  const blockButton = (b: Block, style?: CSSProperties, ghost?: Ghost, room?: number) => (
    <DayBlock key={keyOf(b)} block={b} now={now} actions={blockActions} resize={resize} shift={shift} ghost={ghost} style={style} room={room} tint={tintOf(b.task)} />
  );

  return (
    <div className="tg" style={{ "--tg-from": range.from, "--tg-to": range.to } as CSSProperties}>
      <div ref={head} className="tg-head">
        <div className="tg-row">
          <span />
          {days.map((d, i) => (
            <button
              key={d}
              type="button"
              className="tg-day"
              aria-pressed={d === picked}
              aria-current={d === today ? "date" : undefined}
              aria-label={`星期${WEEKDAYS[i]}，${Number(d.slice(5, 7))}月${Number(d.slice(8))}日${daySpoken(d, marks)}`}
              onClick={() => onPick(d)}
            >
              <small>{d === today ? "今" : WEEKDAYS[i]}</small>
              <span className="cal-num">{Number(d.slice(8))}</span>
              <DayNote date={d} marks={marks} />
            </button>
          ))}
        </div>
        <div className="tg-row tg-allday">
          <span className="tg-gutter">全天</span>
          {days.map((d) => {
            const list = week.get(d)!.filter((b) => !b.time);
            const more = list.length > fits;
            return (
              <div key={d} className="tg-cell" onClick={(e) => onDay(e) && onPick(d)}>
                {(more && !allDay ? list.slice(0, fits - 1) : list).map((b) => blockButton(b))}
                {more && (
                  <button type="button" className="tg-label more" onClick={(e) => (e.stopPropagation(), setAllDay(!allDay))}>
                    {allDay ? "收起" : `+${list.length - fits + 1}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="tg-body">
        <div className="tg-hours" aria-hidden>
          {/* 刻度从露的那一段的头上一直写到 24，头尾两条都压在裁剪线上，字以线为中线上下对称
              （.tg-body 上下各留 9px 的空白）。 */}
          {Array.from({ length: (rangeTo - rangeFrom) / 60 + 1 }, (_, i) => i + rangeFrom / 60)
            .filter((h) => !thisWeek || Math.abs(h * 60 - minutes) >= NEAR_NOW)
            .map((h) => (
              <span key={h} style={{ top: `calc(${h} * var(--hour))` }}>
                {h}:00
              </span>
            ))}
          {thisWeek && minutes >= rangeFrom && minutes <= rangeTo && (
            <span className="now" style={{ top: `calc(${minutes} / 60 * var(--hour))` }}>
              {isoTime(now)}
            </span>
          )}
        </div>
        <div ref={cols} className="tg-cols">
          {/* 现在还没到露的那一段，那条线不在看得见的这一段里，就不画了。 */}
          {thisWeek && minutes >= rangeFrom && minutes <= rangeTo && <div className="tg-now" style={{ top: `calc(${minutes} / 60 * var(--hour))` }} />}
          {days.map((d) => {
            // 只有沾到看得见这一段的那几块才画；整块在段外的，画了也看不见。
            const blocks = week
              .get(d)!
              .filter((b) => b.time)
              .filter((b) => {
                const span = spanOf(b);
                return span.bottom > rangeFrom && span.top < rangeTo;
              });
            const clusters = arrange(blocks);
            // 点空白新建：列还是一整天，照旧按 48 格算；露的段外面点不到，兜个底。
            const pick = (e: React.MouseEvent<HTMLDivElement>) => {
              if (!onDay(e)) return;
              const r = e.currentTarget.getBoundingClientRect();
              const slot = Math.floor(((e.clientY - r.top) / r.height) * 48);
              onPick(d, slotTime(Math.max(rangeFrom / 30, Math.min(47, slot))));
            };
            return (
              <div key={d} className={`tg-col${d === today ? " today" : ""}`} onClick={pick}>
                {d === today && minutes >= rangeFrom && minutes <= rangeTo && (
                  <div className="tg-now-today" style={{ top: `calc(${minutes} / 60 * var(--hour))` }} />
                )}
                {at && d === picked && (
                  // 空白处点一下，这一格上就冒出一个加号；再点它才新建。以前点它只是把选中取消掉，
                  // 加号像是白放的（docs/ui/calendar.md#时间轴）。
                  <button type="button" className="tg-new" aria-label={`在 ${at} 新建事项`} style={place(minutesOf(at), minutesOf(at) + 30, 0, 1)} onClick={(e) => (e.stopPropagation(), setAdding({ date: d, time: at }))}>
                    <Icon of={Plus} size={16} />
                  </button>
                )}
                {clusters.flatMap((cluster) => {
                  // Beside each other as many as there is room for; the rest go together in the last.
                  const k = Math.min(cluster[0].cols, room);
                  const shown = k < cluster[0].cols ? cluster.filter((p) => p.col < k - 1) : cluster;
                  const merged = k < cluster[0].cols ? cluster.filter((p) => p.col >= k - 1) : [];
                  const from = Math.min(...merged.map((p) => p.top));
                  const to = Math.max(...merged.map((p) => p.bottom));
                  /** 块伸出看的那一段时按段的边裁住：顶上被裁掉的一截不画，标题就从看得见的顶上写起，
                   * 名称和「几点到几点」都还在（docs/ui/calendar.md#时间轴）。 */
                  const cut = (top: number, bottom: number) => [Math.max(top, rangeFrom), Math.min(bottom, rangeTo)] as const;
                  const [mergedTop, mergedBottom] = cut(from, Math.max(to, from + 24));
                  return [
                    ...shown.map((p) => {
                      const pulled = ghost?.key === keyOf(p.block) ? ghost : undefined;
                      const box = pulled ?? p;
                      const [top, bottom] = cut(box.top, box.bottom);
                      return blockButton(p.block, isPoint(p.block) ? pointAt(top, p.col, k) : place(top, bottom, p.col, k), pulled, bottom - top);
                    }),
                    ...(merged.length
                      ? [
                          <button
                            key={`merged ${keyOf(cluster[0].block)}`}
                            type="button"
                            className={`tg-block merged ${firstLook(merged.map((p) => p.block))}`}
                            style={place(mergedTop, mergedBottom, k - 1, k)}
                            onClick={(e) => (e.stopPropagation(), setCell({ date: d, top: from, bottom: to, keys: merged.map((p) => keyOf(p.block)) }))}
                          >
                            <span>{shown.length ? `+${merged.length}` : `${merged.length} 项`}</span>
                          </button>,
                        ]
                      : []),
                  ];
                })}
              </div>
            );
          })}
          <div ref={mark} className="tg-mark" style={{ top: `calc(${open} / 60 * var(--hour))` }} />
        </div>
      </div>
      {adding && (
        <NewAt
          date={adding.date}
          time={adding.time}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            // 加好了，选中的那半格收起来，加号也就不占着格子了。
            onPick(adding.date);
          }}
        />
      )}
      {cell && inCell.length > 0 && (
        <Modal title={`${dayName(cell.date)} ${clockOf(cell.top)}–${clockOf(cell.bottom)}`} onClose={() => setCell(null)}>
          <div className="group">
            {inCell.map((b) =>
              b.later ? (
                <Occurrence key={keyOf(b)} task={b.task} meta={`${b.time} · 以后的一次`} onOpen={() => fromPanel.open(b.task)} />
              ) : b.record ? (
                <Occurrence key={keyOf(b)} done task={b.task} meta={`${b.time} · 完成一次 · ${lateness(b.record)}`} onOpen={() => fromPanel.open(b.task)} />
              ) : (
                <TaskRow key={keyOf(b)} task={b.task} board={board} now={now} path selected={selected === b.task.id} actions={fromPanel} />
              ),
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

/** 在 `date` 的 `time` 新建一件事：名字写一行就成，日期和时间就是点中的那一格
 * （docs/ui/calendar.md#时间轴）。 */
function NewAt({ date, time, onClose, onAdded }: { date: string; time: string; onClose(): void; onAdded(): void }) {
  const { board } = useView();
  const commit = useCommit();
  const undo = useUndo();
  const { snack } = useFeedback();
  const [title, setTitle] = useState("");
  const add = () => {
    const name = title.trim();
    if (!name) return;
    const id = uuidv7();
    const r = commit([
      { op: "task.create", id, title: name, sort_key: lastKey(board.contents(null).map((t) => t.sort_key)), due: dueWithDefaults(board, date, time) },
    ]);
    if (r) snack({ text: `已添加“${name}”`, action: "撤销", onAction: () => undo(r.id) });
    onAdded();
  };
  return (
    <Modal title={`${dayName(date)} ${time} · 新建事项`} onClose={onClose}>
      <form
        className="gantt-new tg-new-form"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <label>
          <span>叫什么</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：给妈妈打电话" autoFocus />
        </label>
        <button type="submit" className="gantt-add" disabled={!title.trim()}>
          添加
        </button>
        <button type="button" className="gantt-cancel" onClick={onClose}>
          取消
        </button>
      </form>
    </Modal>
  );
}

/** What is on a day, which opens its task: a block at its time, or a `label`, for one due on the day
 * alone or in the month with titles. That of a task as it is now has the task's menu on a right click. */
export function DayBlock({
  block,
  now,
  actions,
  label,
  tint,
  resize,
  shift,
  ghost,
  room,
  ...rest
}: {
  block: Block;
  now: Date;
  actions: RowActions;
  label?: boolean;
  tint?: FolderTint;
  resize?: Resize;
  shift?: Shift;
  ghost?: Ghost;
  /** How many minutes of it the grid shows, when it runs past the hours on show (time-range.ts). */
  room?: number;
} & Pick<ComponentProps<"button">, "style" | "tabIndex">) {
  const button = <BlockButton {...rest} block={block} label={label || !block.time} tint={tint} resize={resize} shift={shift} ghost={ghost} room={room} onOpen={() => actions.open(block.task)} />;
  return block.later || block.record ? button : <TaskMenu block={block} now={now} actions={actions}>{button}</TaskMenu>;
}

/** Dragging a block's edge, to move where it starts or ends. */
export type Resize = (block: Block, edge: "top" | "bottom") => (e: React.PointerEvent<HTMLElement>) => void;

/** Dragging a block itself, to move it whole. */
export type Shift = (block: Block) => (e: React.PointerEvent<HTMLElement>) => void;

/** A folder's colour as `roles` has it, the icon drawn on the page in each theme, and its red, green and
 * blue for a faint fill of it (`rgba()`, as Chromium 99 has no `color-mix()`). */
export type FolderTint = { light: string; dark: string; rgb: string };

/** A block or a label, in its folder's `tint` when there is one; `rest`, where it goes and what a menu
 * around it adds. A block with a `resize` has an edge at its top and its bottom to drag; one with a
 * `shift` is dragged by its body to move it whole. */
function BlockButton({
  block,
  label,
  tint,
  resize,
  shift,
  ghost,
  room,
  onOpen,
  ...rest
}: { block: Block; label: boolean; tint?: FolderTint; resize?: Resize; shift?: Shift; ghost?: Ghost; room?: number; onOpen(): void } & ComponentProps<"button">) {
  const can = !!shift && !!block.time && !block.later && !block.record && block.look !== "done" && block.look !== "dropped";
  // A line has no edges, only a point to move: what it marks is its start or the time it is due.
  const line = !label && isPoint(block);
  const grip = !!resize && can && !line;
  // Its top edge is its start, which one starting on another day has not got here.
  const top = grip && (block.task.start === null || block.task.start === block.task.due?.date);
  // Half an hour is one line of the grid's height: a second line would be cut in half. So says the part
  // on show, for one that runs past the hours the grid shows.
  const { top: from, bottom: to } = spanOf(block);
  const brief = !label && (room ?? to - from) <= LEAST;
  // A line across the column, its title on it: only one of its times is known (docs/ui/calendar.md).
  const point = line;
  return (
    <button
      {...rest}
      type="button"
      className={`${label ? "tg-label" : "tg-block"} ${block.look}${tint ? " fc" : ""}${brief ? " brief" : ""}${point ? " point" : ""}${ghost ? " dragging" : ""}`}
      style={tint ? ({ ...rest.style, "--fc-light": tint.light, "--fc-dark": tint.dark, "--fc-rgb": tint.rgb } as CSSProperties) : rest.style}
      title={block.task.title}
      onPointerDown={can ? shift!(block) : undefined}
      onClick={(e) => (e.stopPropagation(), onOpen())}
    >
      {point && <i className="tg-dot" aria-hidden />}
      <span>{point ? `${clockOf(ghost ? ghost.top : from)} ${block.task.title}` : block.task.title}</span>
      {!point && block.from !== undefined && <em className="tg-range">{`${clockOf(from)}–${clockOf(to)}`}</em>}
      {ghost && !point && <em className="tg-at">{`${clockOf(ghost.top)}–${clockOf(ghost.bottom)}`}</em>}
      {grip && (
        <>
          {top && <span className="tg-hand top" aria-hidden onPointerDown={resize!(block, "top")} />}
          <span className="tg-hand bottom" aria-hidden onPointerDown={resize!(block, "bottom")} />
        </>
      )}
    </button>
  );
}

/** The task's menu around `children`, on a right click. */
function TaskMenu({ block, now, actions, children }: { block: Block; now: Date; actions: RowActions; children: React.ReactElement }) {
  const { menu, picker } = useTaskMenu(block.task, now, actions, {});
  return (
    <>
      <ContextMenu items={menu}>{children}</ContextMenu>
      {picker}
    </>
  );
}
