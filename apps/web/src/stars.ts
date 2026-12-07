// 只看星标：在“接下来”里只留下加了星的事，按设备、按用户记（docs/design.md#星标）。菜单栏面板和主窗口
// 各看各的，用 `storage` 听见对方改了。

import { useSyncExternalStore } from "react";
import type { Task } from "./api/types/Task";

const PREFIX = "stars-only:";
const listeners = new Set<() => void>();

function onStarsOnly(l: () => void) {
  listeners.add(l);
  addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    removeEventListener("storage", l);
  };
}

const stored = (user: string) => localStorage.getItem(PREFIX + user) === "1";

export const useStarsOnly = (user: string) => useSyncExternalStore(onStarsOnly, () => stored(user));

export function setStarsOnly(user: string, on: boolean) {
  if (on) localStorage.setItem(PREFIX + user, "1");
  else localStorage.removeItem(PREFIX + user);
  for (const l of listeners) l();
}

/** 只看星标时留下的那些。 */
export const starred = (tasks: Task[], on: boolean) => (on ? tasks.filter((t) => t.starred) : tasks);
