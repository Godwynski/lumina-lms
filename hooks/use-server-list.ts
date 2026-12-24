"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveChanges } from "@/components/providers/RealtimeProvider";
import { createCoalescedRunner } from "@/lib/coalesced-runner";

const LIVE_RELOAD_MS = 300;

/**
 * A list the server pages, sorts and searches. The first page comes with the screen; a changed request
 * or a live change in `tables` loads it again, and only the newest answer counts.
 */
export function useServerList<Request extends { page: number }, Data>({ firstRequest, firstData, load, tables }: {
  firstRequest: Request;
  firstData: Data;
  /** Must keep its identity between renders. */
  load: (request: Request) => Promise<Data>;
  tables: readonly string[];
}) {
  const [request, setRequest] = useState(firstRequest);
  const [answer, setAnswer] = useState({ request, data: firstData, dataRequest: request, error: null as unknown });
  const latest = useRef({ request, call: 0 });

  const reload = useCallback(async () => {
    const { request } = latest.current;
    const call = ++latest.current.call;
    const outcome = await load(request).then(
      (data) => ({ data, dataRequest: request, error: null }),
      (error: unknown) => ({ error: error ?? true }),
    );
    if (call === latest.current.call) setAnswer((previous) => ({ ...previous, ...outcome, request }));
  }, [load]);

  useEffect(() => {
    if (latest.current.request === request) return;
    latest.current.request = request;
    void reload();
  }, [request, reload]);

  const liveReload = useRef(() => {});
  useEffect(() => {
    const runner = createCoalescedRunner(reload, LIVE_RELOAD_MS);
    liveReload.current = runner.schedule;
    return runner.cancel;
  }, [reload]);
  useLiveChanges(tables, (change) => {
    if (!change.initial) liveReload.current();
  });

  /** Changes the list; everything but a page change starts again from page 1. */
  const update = useCallback((changes: Partial<Request>) => {
    setRequest((current) => ({ ...current, page: 1, ...changes }));
  }, []);

  return { ...answer, request, update, reload, isLoading: request !== answer.request };
}
