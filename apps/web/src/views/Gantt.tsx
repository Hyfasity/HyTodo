// The gantt page (docs/ui/gantt.md): the projects under 内容项目, a lane each, and their steps as bars
// over the days they run — from the week gone to the month to come, from today. Only a project made
// here is on it: an everyday task is not, however its title reads.

import { ChevronLeft, ChevronRight, FolderCog, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { FolderId } from "../api/types/FolderId";
import type { Op } from "../api/types/Op";
import { day } from "../domain/dates";
import { type Bar, PROJECTS, type Project, TEMPLATE, finding, plusDays, projectOf, stepOf, windowOf } from "../domain/gantt";
import { type Step, PROJECT_HEXES, fillColors, rootOf, useGanttColors, useGanttRoot, useGanttSteps } from "../gantt-settings";
import { useCommit, useUndo, useView } from "../session";
import { useFeedback } from "../ui/feedback";
import { useTaskActions } from "./actions";
import { FolderChecks } from "./pickers";

/** A day's width, wide enough for a step's name in two or three words (docs/ui/gantt.md). */
const COL = 52;
/** A bar's row, and how far down the next one goes. */
const ROW = 32;
/** The colours a project takes, in the order it was made: a project a colour of its own here, whichever
 * colour its folder has, which the calendar keeps for itself (docs/ui/gantt.md#颜色). */
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

export function Gantt() {
  const { board } = useView();
  const commit = useCommit();
  const undo = useUndo();
  const { snack } = useFeedback();
  const actions = useTaskActions();
  const [keyword, setKeyword] = useState("");
  /** Days the window is moved from today: none keeps it on today, which is where it starts. */
  const [shift, setShift] = useState(0);
  /** 要滚到今天的次数：打开时一次，「回到今天」再一次。翻页只是把窗口整体挪一周，不跟着滚。 */
  const [home, setHome] = useState(0);
  const homing = useRef(true);
  const [pull, setPull] = useState<{ id: string; edge: "move" | "from" | "to"; days: number } | null>(null);
  const [adding, setAdding] = useState(false);
  /** The project just made: the lane is scrolled to, so that a bar is not left out of sight. */
  const [focus, setFocus] = useState<string | null>(null);
  /** 刚拖过：松手后浏览器还会补一个 click，别让它顺手把详情打开。 */
  const slid = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  /** 看的是哪个文件夹下的项目：默认「🎬 内容项目」，点工具栏那一格换一个，改名也不怕。 */
  const [rootKept, keepRoot] = useGanttRoot();
  const [steps, keepSteps] = useGanttSteps(TEMPLATE);
  const [pickingRoot, setPickingRoot] = useState(false);
  /** 整个项目都做完的，默认收起来：过去的事翻出来看意义不大，留着只是把一览挤满
   * （docs/ui/gantt.md#项目）。点上面的「已完成」才把它们摊开。 */
  const [showDone, setShowDone] = useState(false);
  // 每个项目的颜色：建好的那个不动，新项目按先后补下一个，日历里也按这一份取色。
  const [colors, keepColors] = useGanttColors();

  const today = board.now.today;
  const anchor = plusDays(today, shift);
  const root = rootOf(board, rootKept);
  const folders = root ? board.subfolders(root) : [];
  // The days the work runs over, before the window is drawn: what it has to hold.
  const dates = folders.flatMap((f) => board.contents(f.id).flatMap((t) => [t.start, t.due?.date]).filter((d): d is string => !!d));
  const first = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null;
  const last = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
  const { from, to, days } = windowOf(anchor, first, last, 0, COL);

  const all = folders
    .map((f, i) => {
      const tasks = board.within(f.id);
      const made = projectOf(f.id, f.name, tasks, from, days);
      if (!made) return null;
      // 整个项目做完了：每一道工序都结束（做完或放弃），不是只看窗口里露出来的那几条。
      const ended = tasks.length > 0 && tasks.every((t) => t.done_at !== null || t.dropped);
      return { ...made, ended, hex: colors[f.id] ?? PROJECT_HEXES[i % PROJECT_HEXES.length] };
    })
    .filter((p): p is Project & { ended: boolean; hex: string } => p !== null);
  const open = all.filter((lane) => !lane.ended);
  const ended = all.filter((lane) => lane.ended);
  const shown = (showDone ? [...open, ...ended] : open).filter((lane) => finding(lane, keyword.trim()));
  // 还没定过颜色的项目补上，存下来：日历取的是这一份，两边才是一个颜色。
  const ids = folders.map((f) => f.id).join();
  useEffect(() => {
    const filled = fillColors(colors, ids ? (ids.split(",") as FolderId[]) : []);
    if (JSON.stringify(filled) !== JSON.stringify(colors)) keepColors(filled);
  }, [ids, colors, keepColors]);

  /** 拖到哪了：`edge` 决定是整条挪、只挪开始日还是只挪截止日，松手才写回。 */
  const dragged = (bar: Bar) => {
    const pulled = pull?.id === bar.task.id ? pull : null;
    if (!pulled) return { from: bar.from, to: bar.to };
    if (pulled.edge === "move") return { from: bar.from + pulled.days, to: bar.to + pulled.days };
    if (pulled.edge === "from") return { from: bar.from + pulled.days, to: bar.to };
    return { from: bar.from, to: bar.to + pulled.days };
  };

  /** Drags `bar` by `edge` to where it would be `days` later: the whole bar, its start or its end. */
  const drag = (bar: Bar, edge: "move" | "from" | "to") => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || bar.task.done_at !== null || bar.task.due?.repeat) return;
    const track = e.currentTarget.closest<HTMLElement>(".gantt-track");
    if (!track) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const perDay = track.getBoundingClientRect().width / days;
    const startX = e.clientX;
    const id = bar.task.id;
    let moved = 0;
    slid.current = false;
    handle.setPointerCapture(e.pointerId);
    // 整条挪：两头一起动；拖左端：只往后到截止那天；拖右端：只往前到开始那天。
    const clamp = (n: number) => {
      if (edge === "move") return Math.max(-bar.from, Math.min(days - 1 - bar.to, n));
      if (edge === "from") return Math.max(-bar.from, Math.min(bar.to - bar.from, n));
      return Math.max(bar.from - bar.to, Math.min(days - 1 - bar.to, n));
    };
    const move = (ev: PointerEvent) => {
      moved = clamp(Math.round((ev.clientX - startX) / perDay));
      setPull({ id, edge, days: moved });
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", cancel);
      if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      setPull(null);
    };
    const up = () => {
      stop();
      slid.current = moved !== 0;
      const task = board.task(id);
      if (!moved || !task?.due) return;
      // 拖右端只改截止日；这件事没有开始日时，把原来的截止日留下当开始日，条子才不会缩回一天。
      // 拖左端只改开始日，截止日不动。整条挪，两头一起改。
      let start = task.start ?? null;
      let due = task.due.date;
      if (edge === "move") {
        due = plusDays(due, moved);
        if (start) start = plusDays(start, moved);
      } else if (edge === "to") {
        due = plusDays(due, moved);
        if (!start && moved > 0) start = task.due.date;
      } else start = plusDays(due, bar.from + moved - bar.to);
      const change = { ...(start && start !== task.start && { start }), ...(due !== task.due.date && { due: { ...task.due, date: due } }) };
      if (!Object.keys(change).length) return;
      const r = commit([{ op: "task.update", id, ...change }]);
      if (r) snack({ text: `改到 ${md(due)}`, action: "撤销", onAction: () => undo(r.id) });
    };
    const cancel = () => stop();
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", cancel);
  };

  /** Makes a project: a folder here, and the steps of the way to publishing, counting back from
   * the day it goes out, each waiting on the one before it (docs/ui/gantt.md#新建项目). */
  const make = (name: string, publish: string) => {
    const folder = uuidv7();
    const ops: Op[] = [];
    let parent = root;
    if (!parent) {
      parent = uuidv7();
      ops.push({ op: "folder.create", id: parent, name: PROJECTS });
      keepRoot(parent);
    }
    ops.push({ op: "folder.create", id: folder, name, parent_id: parent });
    // 工序一环扣一环：文案 → 拍摄 → 粗剪 → 精剪 → 定稿 → 封面 → 上传 → 发布 → 复盘，
    // 前一道没做完，后一道就还等着。发布是节点，复盘在它之后。
    let before: string | null = null;
    for (const step of steps) {
      const id = uuidv7();
      ops.push({ op: "task.create", id, folder_id: folder, title: `【${name}】${step.step}`, due: { date: plusDays(publish, -step.before) } });
      if (before) ops.push({ op: "dep.add", before, after: id });
      before = id;
    }
    const r = commit(ops);
    if (!r) return;
    setAdding(false);
    setKeyword("");
    setFocus(name);
    snack({ text: `已建「${name}」，${steps.length} 道工序排到 ${md(publish)} 发布`, action: "撤销", onAction: () => undo(r.id) });
  };

  const columns = { gridTemplateColumns: `var(--lane) repeat(${days}, minmax(0, 1fr))` } as const;
  const months: { label: string; span: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = day(plusDays(from, i));
    const label = `${d.getFullYear()}年${d.getMonth() + 1}月`;
    const last = months[months.length - 1];
    if (last?.label === label) last.span++;
    else months.push({ label, span: 1 });
  }
  const todayAt = from <= today && today <= to ? Math.round((day(today).getTime() - day(from).getTime()) / 86_400_000) : -1;

  // 打开就停在今天，不让人自己去翻：今天落在视口左边约三成，前面是刚过去的一周。
  // 翻页不算「回到今天」：窗口挪了一周，格子跟着挪，滚动位置不动才看得出翻过去了。
  useEffect(() => {
    const el = scroller.current;
    if (!el || todayAt < 0 || !homing.current) return;
    el.scrollLeft = Math.max(0, todayAt * COL - el.clientWidth * 0.3);
    homing.current = false;
  }, [todayAt, days, home]);

  // 刚建的项目滚到眼前：它常常排在窗口右边，不滚就只看得到一条空泳道。
  useEffect(() => {
    const el = scroller.current;
    if (!focus || !el) return;
    const lane = [...el.querySelectorAll<HTMLElement>(".gantt-lane")].find((l) => l.textContent?.includes(focus));
    const bar = lane?.querySelector<HTMLElement>(".gantt-bar");
    if (bar) {
      const box = bar.getBoundingClientRect();
      const port = el.getBoundingClientRect();
      el.scrollLeft += box.left - port.left - port.width * 0.22;
    }
    setFocus(null);
  }, [focus]);

  return (
    <div className="gantt" style={{ "--days": days, "--day": `${COL}px` } as React.CSSProperties}>
      <div className="gantt-bar-top">
        <div className="gantt-month">
          <button type="button" className="icon-btn" aria-label="往前" onClick={() => setShift((n) => n - 7)}>
            <ChevronLeft size={17} />
          </button>
          <strong>
            {md(from)} – {md(to)}
          </strong>
          <button type="button" className="icon-btn" aria-label="往后" onClick={() => setShift((n) => n + 7)}>
            <ChevronRight size={17} />
          </button>
          {shift !== 0 && (
            <button
              type="button"
              className="gantt-today"
              onClick={() => {
                homing.current = true;
                setShift(0);
                setHome((n) => n + 1);
              }}
            >
              回到今天
            </button>
          )}
        </div>
        <span className="gantt-count">{open.length ? `${open.length} 个项目在做` : ""}</span>
        {ended.length > 0 && (
          <button type="button" className={showDone ? "gantt-cancel on" : "gantt-cancel"} aria-pressed={showDone} onClick={() => setShowDone(!showDone)}>
            {showDone ? "收起" : `已完成 ${ended.length} 个`}
          </button>
        )}
          <label className="gantt-find">
          <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="找项目，如 铅笔芯" autoComplete="off" />
        </label>
        <button type="button" className="gantt-root" onClick={() => setPickingRoot(true)} title="甘特图看这个文件夹里的项目，点一下换一个">
          <FolderCog size={15} />
          {root ? board.folderName(root) : "选项目文件夹"}
        </button>
        <button type="button" className="gantt-add" onClick={() => setAdding((v) => !v)}>
          <Plus size={15} />
          新建项目
        </button>
      </div>

      {pickingRoot && (
        <FolderChecks
          title="项目文件夹"
          note="点一个文件夹，甘特图就看它里面的项目。项目都做完的会自己收起来。"
          chosen={[root]}
          onChange={(to) => {
            const picked = to.find((f): f is FolderId => f !== null);
            if (picked) keepRoot(picked);
            setPickingRoot(false);
          }}
          onClose={() => setPickingRoot(false)}
        />
      )}

      {adding && <NewProject publish={plusDays(today, 4)} steps={steps} onSteps={keepSteps} onCancel={() => setAdding(false)} onMake={make} />}

      <div className="gantt-scroll" ref={scroller}>
        {!root || !all.length ? (
          <p className="gantt-empty">
            {!root
              ? `还没有「${PROJECTS}」这个文件夹。点「新建项目」，第一件事就是建它。`
              : "这个文件夹里还没有项目。点「新建项目」写一个：给它一个发布日，九道工序会自己倒排出来。"}
          </p>
        ) : !shown.length ? (
          <p className="gantt-empty">
            {keyword.trim() ? `没有和“${keyword.trim()}”有关的项目。` : `这里的项目都做完了，先收起来了。点上面的「已完成 ${ended.length} 个」还能翻出来看。`}
          </p>
        ) : (
          <>
            <div className="gantt-months" style={columns}>
              <span className="gantt-gutter" />
              {months.map((m) => (
                <span key={m.label} style={{ gridColumn: `span ${m.span}` }}>
                  {m.label}
                </span>
              ))}
            </div>
            <div className="gantt-days" style={columns}>
              <span className="gantt-gutter" />
              {Array.from({ length: days }, (_, i) => {
                const date = plusDays(from, i);
                const at = day(date);
                return (
                  <span key={date} className={`${at.getDay() === 0 || at.getDay() === 6 ? "week" : ""}${date === today ? " today" : ""}`}>
                    <b>{at.getDate()}</b>
                    <small>{WEEK[at.getDay()]}</small>
                  </span>
                );
              })}
            </div>
            {shown.map((lane) => (
              <div key={lane.id} className="gantt-lane" style={columns}>
                <div className="gantt-name" title={`${lane.name}${lane.publish ? ` · 发布 ${lane.publish}` : ""}`}>
                  <i className="gantt-dot" style={{ background: lane.hex }} />
                  <span>
                    <b>{lane.name}</b>
                    <small>{lane.bars.filter((b) => b.task.done_at !== null).length}/{lane.bars.length} · {lane.publish ? `发布 ${md(lane.publish)}` : "未排发布日"}</small>
                  </span>
                </div>
                <div className="gantt-track" style={{ height: lane.rows * ROW }}>
                  {todayAt >= 0 && <i className="gantt-now" style={{ left: `${((todayAt + 0.5) / days) * 100}%` }} />}
                  {lane.bars.map((bar) => {
                    const { from, to } = dragged(bar);
                    const done = bar.task.done_at !== null;
                    return (
                      <button
                        key={bar.task.id}
                        type="button"
                        className={`gantt-bar${done ? " done" : ""}${bar.task.dropped ? " dropped" : ""}${pull?.id === bar.task.id ? " dragging" : ""}`}
                        style={{ left: `calc(${(from / days) * 100}% + 4px)`, width: `calc(${((to - from + 1) / days) * 100}% - 8px)`, top: bar.row * ROW + 4, background: lane.hex }}
                        title={`${bar.task.title}${bar.task.due?.time ? ` ${bar.task.due.time}` : ""}`}
                        aria-label={bar.task.title}
                        onPointerDown={drag(bar, "move")}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (slid.current) return;
                          actions.open(bar.task);
                        }}
                      >
                        <span className="gantt-hand left" onPointerDown={drag(bar, "from")} />
                        <span className="gantt-text">{stepOf(bar.task.title)}</span>
                        <span className="gantt-hand right" onPointerDown={drag(bar, "to")} />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

/** The form a project is written in, under the toolbar: its name, and the day it goes out; and, behind
 * “改模板”, the steps that are laid out for it, which can be changed and kept (docs/ui/gantt.md#新建项目). */
function NewProject({
  publish,
  steps,
  onSteps,
  onCancel,
  onMake,
}: {
  publish: string;
  steps: Step[];
  onSteps(steps: Step[]): void;
  onCancel(): void;
  onMake(name: string, publish: string): void;
}) {
  const [name, setName] = useState("");
  const [goes, setGoes] = useState(publish);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Step[]>(steps);
  const set = (i: number, change: Partial<Step>) => setDraft(draft.map((s, at) => (at === i ? { ...s, ...change } : s)));
  return (
    <form
      className="gantt-new"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onMake(name.trim(), goes);
      }}
    >
      <label>
        <span>项目名</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：冰箱里的霜" autoFocus />
      </label>
      <label>
        <span>发布日</span>
        <input type="date" value={goes} onChange={(e) => setGoes(e.target.value)} />
      </label>
      <button type="submit" className="gantt-add" disabled={!name.trim()}>
        建 {steps.length} 道工序
      </button>
      <button type="button" className="gantt-cancel" onClick={onCancel}>
        取消
      </button>
      <button type="button" className={editing ? "gantt-cancel on" : "gantt-cancel"} onClick={() => (setDraft(steps), setEditing(!editing))}>
        改模板
      </button>
      {editing ? (
        <div className="gantt-steps">
          {draft.map((s, i) => (
            <div key={i} className="gantt-step">
              <input value={s.step} onChange={(e) => set(i, { step: e.target.value })} aria-label={`第 ${i + 1} 道工序`} placeholder="叫什么，例如：写文案" />
              <label className="gantt-step-day">
                <span>发布前</span>
                <input type="number" value={s.before} onChange={(e) => set(i, { before: Number(e.target.value) })} aria-label={`第 ${i + 1} 道工序排在发布前几天`} />
                <span>天</span>
              </label>
              <button type="button" className="gantt-step-del" aria-label={`删掉第 ${i + 1} 道工序`} onClick={() => setDraft(draft.filter((_, at) => at !== i))}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="gantt-step-acts">
            <button type="button" className="gantt-cancel" onClick={() => setDraft([...draft, { step: "", before: (draft[draft.length - 1]?.before ?? 1) - 1 }])}>
              加一道
            </button>
            <button type="button" className="gantt-add" disabled={!draft.some((s) => s.step.trim())} onClick={() => (onSteps(draft.filter((s) => s.step.trim())), setEditing(false))}>
              存下这套工序
            </button>
          </div>
          <p>发布前 0 天就是发布那天，负数排在发布之后（如复盘）；每一道都等着前一道做完。</p>
        </div>
      ) : (
        <p>从发布日往回数，{steps.map((s) => s.step.split("：")[0].slice(0, 6)).join("、")}各落一天；发布是节点，后面的工序排在发布之后。</p>
      )}
    </form>
  );
}
