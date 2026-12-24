/**
 * Runs `task` at most once per `waitMs`, however often `schedule()` is called, and never while the
 * tab is hidden or an earlier run is still going: a run that falls due then waits for that to end.
 */
export function createCoalescedRunner(task: () => void | Promise<void>, waitMs: number, doc: Document | null = globalThis.document ?? null) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let waiting = false;

  const run = async () => {
    timer = undefined;
    waiting = running || doc?.visibilityState === "hidden";
    if (waiting) return;
    running = true;
    try {
      await task();
    } finally {
      running = false;
    }
    if (waiting) void run();
  };
  const onVisibility = () => {
    if (waiting && doc?.visibilityState === "visible") void run();
  };
  doc?.addEventListener("visibilitychange", onVisibility);

  return {
    schedule: () => {
      if (timer === undefined) timer = setTimeout(() => void run(), waitMs);
    },
    cancel: () => {
      clearTimeout(timer);
      timer = undefined;
      waiting = false;
      doc?.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
