// The habits page (docs/ui/habits.md), after TickTick's: a habit a row, ticked on the days it is done,
// the week behind it in cells, and how many days running it has been kept.

import { Archive, Check, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { Extra } from "../api/types/Extra";
import type { ExtraId } from "../api/types/ExtraId";
import { dateOfDay, dayNumber, dayText } from "../domain/anniversary";
import { lastKey } from "../domain/apply";
import { useCommit, useUndo, useView } from "../session";
import { useFeedback } from "../ui/feedback";
import { useMedia } from "../ui/hooks";
import { Icon } from "../ui/icons";
import { Mascot } from "../ui/mascot";

type Habit = Extract<Extra, { kind: "habit" }>;
type Check = Extract<Extra, { kind: "habit_check" }>;

/** Monday first, as the week is paged by. */
const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

/** Monday is 0 and Sunday 6: which column a day falls in. */
const weekdayOf = (day: string) => (dayNumber(day) + 3) % 7;

/** 后面连着几天都打了卡，从今天（今天还没打就从昨天）往回数。 */
function streak(checks: Check[], today: string) {
  const days = new Set(checks.map((c) => c.day));
  let n = 0;
  let at = dayNumber(today);
  if (!days.has(today)) at -= 1;
  while (days.has(dateOfDay(at))) {
    n += 1;
    at -= 1;
  }
  return n;
}

export function Habits() {
  const { board } = useView();
  const commit = useCommit();
  const undo = useUndo();
  const { snack } = useFeedback();
  const today = board.now.today;
  const every = board.extrasOf("habit");
  const habits = every.filter((h) => !h.archived);
  const archived = every.filter((h) => h.archived);
  const all = board.extrasOf("habit_check");
  const [name, setName] = useState("");
  /** 归档的收在下面，点开才看，不占地方。 */
  const [showArchived, setShowArchived] = useState(false);
  /** 从本周往回翻了几周：0 是含今天的那一周，也翻不过它。 */
  const [back, setBack] = useState(0);
  // 宽屏一次看两周，窄屏一周；对齐到周一，格子下面才好标星期。
  const span = useMedia("(min-width: 1100px)") ? 14 : 7;
  const weekStart = dayNumber(today) - weekdayOf(today) - back * 7;
  const days = Array.from({ length: span }, (_, i) => dateOfDay(weekStart + i - (span - 7)));

  /** 所有打卡里最早的那一天：翻到那一周，老记录不用一周一周倒着点。 */
  const earliest = all.length ? all.reduce((min, c) => (c.day < min ? c.day : min), today) : null;
  const jumpEarliest = () => {
    if (!earliest) return;
    const weeks = Math.round((dayNumber(today) - weekdayOf(today) - (dayNumber(earliest) - weekdayOf(earliest))) / 7);
    setBack(Math.max(0, weeks));
  };

  const toggle = (habit: Habit, day: string) => {
    const had = all.find((c) => c.habit_id === habit.id && c.day === day);
    if (had) {
      commit([{ op: "extra.delete", id: had.id }]);
      return;
    }
    const check: Extra = { kind: "habit_check", id: uuidv7() as ExtraId, habit_id: habit.id, day };
    commit([{ op: "extra.put", extra: check }]);
  };

  const add = () => {
    if (!name.trim()) return;
    const keys = board.extrasOf("habit").map((h) => h.sort_key);
    const habit: Extra = {
      kind: "habit",
      id: uuidv7() as ExtraId,
      title: name.trim(),
      color: null,
      sort_key: lastKey(keys),
      archived: false,
    };
    const r = commit([{ op: "extra.put", extra: habit }]);
    if (!r) return;
    setName("");
    snack({ text: `已加上「${habit.title}」`, action: "撤销", onAction: () => undo(r.id) });
  };

  const remove = (habit: Habit) => {
    const r = commit([{ op: "extra.delete", id: habit.id }]);
    if (r) snack({ text: `已删掉「${habit.title}」和它的打卡`, action: "撤销", onAction: () => undo(r.id) });
  };

  /** 归档：从列表里收起来，打卡记录一条不动，想接着做再拿出来（docs/ui/habits.md#归档）。 */
  const archive = (habit: Habit, yes: boolean) => {
    const r = commit([{ op: "extra.put", extra: { ...habit, archived: yes } }]);
    if (!r) return;
    snack({
      text: yes ? `已归档「${habit.title}」，打卡都留着` : `「${habit.title}」回来了`,
      action: "撤销",
      onAction: () => undo(r.id),
    });
  };

  return (
    <div className="habits">
      <form
        className="habit-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="想坚持的一件事，例如：练琴一小时" autoComplete="off" />
        
        <button type="submit" className="gantt-add" disabled={!name.trim()}>
          <Plus size={15} />
          加一个习惯
        </button>
      </form>

      {!habits.length && (
        <div className="empty has-mascot">
          <Mascot name="good" size={84} />
          <p>还没有习惯。写下一个，每天来点一下：连成一片，就是养成了。</p>
        </div>
      )}

      {!!habits.length && (
        <div className="habit-bar">
          {back > 0 && (
            <button type="button" className="habit-back" onClick={() => setBack(0)}>
              回到本周
            </button>
          )}
          {earliest && back === 0 && (
            <button type="button" className="habit-back" onClick={jumpEarliest}>
              最早一次
            </button>
          )}
          <span className="habit-navs">
            <button type="button" className="habit-nav" aria-label="上一周" onClick={() => setBack(back + 1)}>
              <Icon of={ChevronLeft} size={16} />
            </button>
            {/* 读屏在翻周时也要听到翻到了哪一周。 */}
            <span className="habit-range" aria-live="polite">
              {dayText(days[0], today)} – {dayText(days[days.length - 1], today)}
            </span>
            <button
              type="button"
              className="habit-nav"
              aria-label="下一周"
              disabled={back === 0}
              onClick={() => setBack(back - 1)}
            >
              <Icon of={ChevronRight} size={16} />
            </button>
          </span>
        </div>
      )}

      <ul className="habit-list">
        {habits.map((habit) => {
          const mine = all.filter((c) => c.habit_id === habit.id);
          const done = mine.some((c) => c.day === today);
          const run = streak(mine, today);
          return (
            <li key={habit.id} className={`habit${done ? " done" : ""}`}>
              <button
                type="button"
                className={`habit-tick${done ? " on" : ""}`}
                aria-pressed={done}
                aria-label={`${habit.title}：今天${done ? "已打卡" : "打卡"}`}
                onClick={() => toggle(habit, today)}
              >
                {done && <Icon of={Check} size={16} />}
              </button>
              <span className="habit-name">
                <b>{habit.title}</b>
                <small>
                  {run ? `连续 ${run} 天` : done ? "今天打了" : "今天还没打"}
                  {mine.length > 0 && ` · 共 ${mine.length} 次`}
                  {!!habit.task_ids?.length && ` · 关联 ${habit.task_ids.length} 件事`}
                </small>
              </span>
              <span className="habit-week" style={{ "--n": days.length }}>
                {days.map((d) => (
                  <span key={`w${d}`} className="habit-dow" aria-hidden>
                    {WEEKDAYS[weekdayOf(d)]}
                  </span>
                ))}
                {days.map((d) => {
                  const on = mine.some((c) => c.day === d);
                  return (
                    <button
                      key={d}
                      type="button"
                      className={`habit-day${on ? " on" : ""}${d === today ? " today" : ""}`}
                      aria-pressed={on}
                      // 还没到的日子不能提前打卡。
                      disabled={d > today}
                      aria-label={`${dayText(d, today)}${d === today ? "，今天" : ""}${on ? "，已打卡" : "，未打卡"}`}
                      onClick={() => toggle(habit, d)}
                    >
                      {Number(d.slice(8, 10))}
                    </button>
                  );
                })}
              </span>
              <span className="habit-acts">
                <button type="button" className="habit-act" aria-label={`归档「${habit.title}」`} title="归档：收起来，打卡留着" onClick={() => archive(habit, true)}>
                  <Icon of={Archive} size={16} />
                </button>
                <button type="button" className="habit-act danger" aria-label={`删掉「${habit.title}」`} title="删掉，连打卡一起" onClick={() => remove(habit)}>
                  <Icon of={Trash2} size={16} />
                </button>
              </span>
            </li>
          );
        })}
      </ul>

      {!!archived.length && (
        <div className="habit-archived">
          <button type="button" className="habit-back" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? "收起已归档" : `已归档 ${archived.length} 个`}
          </button>
          {showArchived && (
            <ul className="habit-list">
              {archived.map((habit) => (
                <li key={habit.id} className="habit is-archived">
                  <span className="habit-name">
                    <b>{habit.title}</b>
                    <small>已归档 · 共 {all.filter((c) => c.habit_id === habit.id).length} 次</small>
                  </span>
                  <button type="button" className="habit-act-text" onClick={() => archive(habit, false)}>
                    拿出来接着做
                  </button>
                  <button type="button" className="habit-act danger" aria-label={`删掉「${habit.title}」`} onClick={() => remove(habit)}>
                    <Icon of={Trash2} size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
