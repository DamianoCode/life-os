"use client";

import { useSyncExternalStore } from "react";

type Notice = { text: string; error: boolean };

const shownFor = 6_000;
let current: Notice | null = null;
let timer: number | undefined;
const listeners = new Set<() => void>();

function show(notice: Notice | null) {
  current = notice;
  for (const listener of listeners) listener();
}

/** Says what happened to a task outside its row, which may be in another group or off the screen by then. */
export function sayAboutTask(notice: Notice) {
  window.clearTimeout(timer);
  show(notice);
  timer = window.setTimeout(() => show(null), shownFor);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** In the frame of every page. */
export function TaskNoticeHost() {
  const notice = useSyncExternalStore(subscribe, () => current, () => null);
  if (!notice) return null;
  return <p className="task-notice" role={notice.error ? "alert" : "status"}><span>{notice.text}</span></p>;
}
