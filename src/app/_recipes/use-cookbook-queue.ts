"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelCookbookQueue, cookbookFragmentOutcome, cookbookNetworkError, finishCookbookJob, nextCookbookJobs, resumeCookbookQueue,
  startCookbookJob, type CookbookFragmentOutcome, type CookbookQueue, type CookbookSourcePage,
} from "@/modules/kitchen/cookbook/import-queue";

type Options = {
  householdId: string;
  /** A recipe's page as it is saved (the book's number or the page of the file). */
  source: (page: number) => CookbookSourcePage;
  /** Called with every new state, to keep the progress in the tab. */
  persist: (queue: CookbookQueue) => void;
};

/**
 * Runs the queue of fragments against `POST /przepisy/import/fragment`: at most two at once, waits
 * after a busy 429, stops (keeping progress) at the daily limit, splits fragments the model could not
 * take. The rules are in `import-queue.ts`; this hook only does the requests and the timers.
 */
export function useCookbookQueue({ householdId, source, persist }: Options) {
  const [queue, setQueue] = useState<CookbookQueue | null>(null);
  const current = useRef<CookbookQueue | null>(null);
  const requests = useRef(new Map<string, AbortController>());
  /** Bumped by every new queue, so a late answer for the queue before is dropped. */
  const generation = useRef(0);
  const options = useRef({ householdId, source, persist });
  useEffect(() => {
    options.current = { householdId, source, persist };
  });

  const commit = useCallback((next: CookbookQueue) => {
    current.current = next;
    setQueue(next);
    options.current.persist(next);
  }, []);

  const read = useCallback(async (id: string): Promise<CookbookFragmentOutcome> => {
    const job = current.current?.jobs.find((item) => item.id === id);
    if (!job) return { kind: "cancelled" };
    const controller = new AbortController();
    requests.current.set(id, controller);
    try {
      const response = await fetch("/przepisy/import/fragment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId: options.current.householdId, pages: job.chunk.pages }),
        signal: controller.signal,
      });
      const body: unknown = await response.json().catch(() => null);
      return cookbookFragmentOutcome(response.status, body, options.current.source);
    } catch {
      return controller.signal.aborted ? { kind: "cancelled" } : { kind: "failed", error: cookbookNetworkError };
    } finally {
      requests.current.delete(id);
    }
  }, []);

  const pump = useCallback(() => {
    let state = current.current;
    if (!state) return;
    const ids = nextCookbookJobs(state);
    if (ids.length === 0) return;
    for (const id of ids) state = startCookbookJob(state, id);
    commit(state);
    const started = generation.current;
    for (const id of ids) {
      void read(id).then((outcome) => {
        // A new import (or leaving the page) replaced this queue: its late answer is dropped.
        if (started !== generation.current || !current.current) return;
        commit(finishCookbookJob(current.current, id, outcome, Date.now()));
        pump();
      });
    }
  }, [commit, read]);

  const abortAll = useCallback(() => {
    for (const controller of requests.current.values()) controller.abort();
  }, []);

  /** Starts reading a queue (new or resumed). */
  const start = useCallback((next: CookbookQueue) => {
    abortAll();
    generation.current += 1;
    commit(resumeCookbookQueue(next));
    pump();
  }, [abortAll, commit, pump]);

  const resume = useCallback((retryFailed = false) => {
    if (!current.current) return;
    commit(resumeCookbookQueue(current.current, { retryFailed }));
    pump();
  }, [commit, pump]);

  /**
   * Stops sending new fragments. Fragments already sent finish and their recipes are kept (they are
   * paid and counted against the limit already), unless `abort`: then they stay to read.
   */
  const cancel = useCallback(({ abort = false } = {}) => {
    if (!current.current) return;
    commit(cancelCookbookQueue(current.current));
    if (abort) abortAll();
  }, [abortAll, commit]);

  /** Changes the queue outside of a read, e.g. drops the recipes just saved. */
  const update = useCallback((change: (queue: CookbookQueue) => CookbookQueue) => {
    if (current.current) commit(change(current.current));
  }, [commit]);

  const clear = useCallback(() => {
    abortAll();
    generation.current += 1;
    current.current = null;
    setQueue(null);
  }, [abortAll]);

  // After a busy 429: go on by itself once the wait is over.
  const waitUntil = queue?.pause?.kind === "wait" ? queue.pause.until : null;
  useEffect(() => {
    if (waitUntil === null) return;
    const timer = setTimeout(() => resume(), Math.max(0, waitUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [waitUntil, resume]);

  // Leaving the page stops every request (the server stops waiting for the provider too).
  useEffect(() => () => {
    generation.current += 1;
    current.current = null;
    abortAll();
  }, [abortAll]);

  return { queue, start, resume, cancel, clear, update };
}

/** Seconds left until `until`, ticking once a second (for the countdown after a busy 429). */
export function useSecondsLeft(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
}
