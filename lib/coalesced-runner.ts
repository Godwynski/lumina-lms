/**
 * Runs `task` at most once per `waitMs`, however often `schedule()` is called, and never while the
 * tab is hidden: a run that falls due then waits until the tab is visible again.
 */
export function createCoalescedRunner(task: () => void, waitMs: number, doc: Document | null = globalThis.document ?? null) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waitingForTab = false;

  const run = () => {
    timer = undefined;
    if (doc?.visibilityState === "hidden") {
      waitingForTab = true;
      return;
    }
    waitingForTab = false;
    task();
  };
  const onVisibility = () => {
    if (waitingForTab && doc?.visibilityState === "visible") run();
  };
  doc?.addEventListener("visibilitychange", onVisibility);

  return {
    schedule: () => {
      if (timer === undefined) timer = setTimeout(run, waitMs);
    },
    cancel: () => {
      clearTimeout(timer);
      timer = undefined;
      waitingForTab = false;
      doc?.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
