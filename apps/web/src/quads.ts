// 四象限筛选：在“接下来”里只看某几个象限的事，和星标筛选一样按设备、按用户记
// （docs/ui/next.md#四象限），菜单栏面板和主窗口各看各的。

import { useSyncExternalStore } from "react";
import { QUADRANTS, type Quadrant } from "./domain/quadrant";

const PREFIX = "quads:";
const listeners = new Set<() => void>();
/** 读出来的一直是同一个数组，`useSyncExternalStore` 才认得出没变。 */
const cache = new Map<string, Quadrant[]>();

function onQuads(l: () => void) {
  listeners.add(l);
  addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    removeEventListener("storage", l);
  };
}

function stored(user: string): Quadrant[] {
  const had = cache.get(user);
  if (had) return had;
  const raw = localStorage.getItem(PREFIX + user);
  const list = raw ? raw.split(",").filter((q): q is Quadrant => (QUADRANTS as readonly string[]).includes(q)) : [];
  cache.set(user, list);
  return list;
}

/** 一个都没选就是全部，和文件夹筛选一样。 */
export const useQuads = (user: string) => useSyncExternalStore(onQuads, () => stored(user));

export function setQuads(user: string, quads: Quadrant[]) {
  const next = QUADRANTS.filter((q) => quads.includes(q));
  cache.set(user, next);
  if (next.length) localStorage.setItem(PREFIX + user, next.join(","));
  else localStorage.removeItem(PREFIX + user);
  for (const l of listeners) l();
}
