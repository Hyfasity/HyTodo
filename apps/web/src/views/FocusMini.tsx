// The pomodoro's floating window, on the desktop (docs/desktop.md#番茄钟浮窗): what is left of the
// stretch as a small card, or as a bar against the right edge of the screen. It reads and writes the
// same `nexttodo.focus` the page does, so both windows are the same timer and either can start it.

import { Coffee, Pause, Play, SkipForward, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dockFocus, focusDocked, hideFocus } from "../desktop";
import { BREAK, KEY, type Saved, clock, read, stateOf, write } from "../domain/pomodoro";
import { ring } from "../ui/ring";

export function FocusMini() {
  const [saved, setSaved] = useState<Saved>(read);
  const [now, setNow] = useState(() => Date.now());
  const [docked, setDocked] = useState(false);
  const rang = useRef<number | null>(null);

  // It was left as a bar: draw itself as one.
  useEffect(() => {
    void focusDocked().then(setDocked, () => undefined);
  }, []);

  const { counting, left, running, spent, total, share, shown } = stateOf(saved, now);
  /** 这一段走完了，等人点「开始休息」。 */
  const finished = !counting && saved.phase === "work" && left === 0;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [running]);

  // 到点的响声：页面在这一页上时它先清掉 `end`，浮窗这边就不响了，两个窗口也就只响一次。
  useEffect(() => {
    if (counting || saved.end === null || left > 0 || rang.current === saved.end) return;
    rang.current = saved.end;
    ring();
  }, [counting, saved.end, left]);

  // The page's own changes, in the main window: the same timer, kept in step.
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

  const keep = (next: Saved) => {
    setSaved(next);
    write(next);
  };
  const start = () => {
    setNow(Date.now());
    if (counting) keep({ ...saved, phase: "work", since: Date.now() });
    else keep({ ...saved, end: Date.now() + left * 1000 });
  };
  const pause = () => (counting ? keep({ ...saved, since: null, spent: Math.round(spent) }) : keep({ ...saved, end: null, left }));
  const rest = () => keep({ ...saved, phase: "break", end: Date.now() + BREAK * 60_000, left: BREAK * 60 });
  const skip = () => keep({ ...saved, phase: "work", end: null, left: saved.minutes * 60 });
  const draw = (next: boolean) => {
    setDocked(next);
    void dockFocus(next);
  };

  if (docked) {
    return (
      <button type="button" className="fm-bar" title={`${saved.phase === "break" ? "休息" : "专注"} ${clock(shown)}，点一下展开`} onClick={() => draw(false)}>
        <i style={{ height: `${Math.round(share * 100)}%` }} />
      </button>
    );
  }

  return (
    <div className="fm">
      <header className="fm-head" data-tauri-drag-region>
        <span className="fm-phase">{saved.phase === "break" ? "休息" : counting ? "正计时" : "专注"}</span>
        <span className="fm-long">{saved.phase === "break" ? `${BREAK} 分钟` : `${saved.minutes} 分钟`}</span>
        <button type="button" className="fm-x" aria-label="收起浮窗" onClick={() => void hideFocus()}>
          <X size={13} />
        </button>
      </header>

      <b className={`fm-time${running ? " on" : ""}`}>{clock(shown)}</b>
      <div className="fm-track">
        <i style={{ width: `${Math.round(share * 100)}%` }} />
      </div>

      <div className="fm-acts">
        {running ? (
          <button type="button" className="fm-main" onClick={pause}>
            <Pause size={14} />
            暂停
          </button>
        ) : finished ? (
          <button type="button" className="fm-main" onClick={rest}>
            <Coffee size={14} />
            开始休息
          </button>
        ) : (
          <button type="button" className="fm-main" onClick={start} disabled={!counting && left <= 0}>
            <Play size={14} />
            {left === total ? "开始" : "接着来"}
          </button>
        )}
        {saved.phase === "break" && (
          <button type="button" className="fm-small" aria-label="跳过休息" onClick={skip}>
            <SkipForward size={14} />
          </button>
        )}
        <button type="button" className="fm-small" aria-label="缩到屏幕右边" title="缩到屏幕右边，只留一条进度" onClick={() => draw(true)}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
            <rect x="1.5" y="2.5" width="13" height="11" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <rect x="9.5" y="4.5" width="3.5" height="7" rx="1.2" fill="currentColor" />
          </svg>
        </button>
      </div>
    </div>
  );
}
