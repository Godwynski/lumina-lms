"use client";

import { createContext, startTransition, useContext, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { loadClient } from "@/lib/supabase/lazy-client";
import { createCoalescedRunner } from "@/lib/coalesced-runner";

/**
 * One realtime connection per tab, fed by Broadcast from Database (see broadcast_change() in
 * supabase/schema_clean_install.sql). Every screen listens here instead of opening its own
 * postgres_changes channel, and all their page refreshes are merged into one.
 */

export type LiveOp = "INSERT" | "UPDATE" | "DELETE" | "RESYNC";
export type LiveRow = Record<string, unknown>;
/** RESYNC (table "*") means the connection (re)joined and events may have been missed; `initial` on the first join. */
export type LiveChange = { table: string; op: LiveOp; rows: LiveRow[]; initial?: boolean };
type Listener = (change: LiveChange) => void;

type RealtimeContextValue = {
  listen: (tables: readonly string[], listener: Listener) => () => void;
  refreshSoon: () => void;
};

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export const REFRESH_WAIT_MS = 750;

export function liveTopics(userId: string, isStaff: boolean) {
  return ["lumina:catalog", `lumina:user:${userId}`, ...(isStaff ? ["lumina:staff"] : [])];
}

export function RealtimeProvider({
  userId,
  isStaff,
  children,
}: {
  userId: string;
  isStaff: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const listeners = useRef(new Set<{ tables: ReadonlySet<string>; listener: Listener }>());
  const scheduleRefresh = useRef<() => void>(() => {});
  useEffect(() => {
    const runner = createCoalescedRunner(() => startTransition(() => router.refresh()), REFRESH_WAIT_MS);
    scheduleRefresh.current = runner.schedule;
    return () => {
      runner.cancel();
      scheduleRefresh.current = () => {};
    };
  }, [router]);

  useEffect(() => {
    const emit = (change: LiveChange) => {
      for (const entry of listeners.current) {
        if (change.op === "RESYNC" || entry.tables.has(change.table)) entry.listener(change);
      }
    };
    const userTopic = `lumina:user:${userId}`;
    let stop = () => {};
    let stopped = false;
    // Offline: the page still works, only live updates are missing.
    void loadClient().catch(() => null).then((supabase) => {
      if (!supabase || stopped) return;
      const channels = liveTopics(userId, isStaff).map((topic) => {
        let joined = false;
        return supabase
          .channel(topic, { config: { private: true } })
          .on("broadcast", { event: "*" }, ({ event, payload }) => {
            const body = (payload ?? {}) as { op?: LiveOp; rows?: LiveRow[] };
            emit({ table: event, op: body.op ?? "UPDATE", rows: Array.isArray(body.rows) ? body.rows : [] });
          })
          .subscribe((status) => {
            // All topics share one socket, so the user topic alone reports (re)joins.
            if (status !== "SUBSCRIBED" || topic !== userTopic) return;
            emit({ table: "*", op: "RESYNC", rows: [], initial: !joined });
            joined = true;
          });
      });
      stop = () => {
        for (const channel of channels) void supabase.removeChannel(channel);
      };
    });
    return () => {
      stopped = true;
      stop();
    };
  }, [userId, isStaff]);

  const value = useMemo<RealtimeContextValue>(() => ({
    listen: (tables, listener) => {
      const entry = { tables: new Set(tables), listener };
      listeners.current.add(entry);
      return () => { listeners.current.delete(entry); };
    },
    refreshSoon: () => scheduleRefresh.current(),
  }), []);

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

/** The shared realtime connection, or null outside the signed-in app (public pages, tests). */
export function useRealtime() {
  return useContext(RealtimeContext);
}

/** Calls `listener` for changes to `tables` (and on reconnects). The latest listener is always used. */
export function useLiveChanges(tables: readonly string[], listener: Listener) {
  const realtime = useRealtime();
  const latest = useRef(listener);
  useEffect(() => { latest.current = listener; });
  const key = tables.join(",");
  useEffect(() => {
    if (!realtime) return;
    return realtime.listen(key.split(","), (change) => latest.current(change));
  }, [realtime, key]);
}

/**
 * Re-renders the page's server data (one merged router.refresh per tab) when `tables` change.
 * `matches` narrows it to the rows this screen shows. A reconnect refreshes too, except the first join.
 */
export function useLiveRefresh(tables: readonly string[], matches?: (change: LiveChange) => boolean) {
  const realtime = useRealtime();
  useLiveChanges(tables, (change) => {
    if (change.op === "RESYNC") {
      if (!change.initial) realtime?.refreshSoon();
      return;
    }
    if (!matches || matches(change)) realtime?.refreshSoon();
  });
}

/** True when any changed row has `field` equal to `value`. */
export const rowsHave = (change: LiveChange, field: string, value: unknown) =>
  change.rows.some((row) => row[field] === value);
