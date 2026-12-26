const INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

declare global {
  var __emsOverdueSchedulerStarted: boolean | undefined;
}

export async function register(): Promise<void> {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    if (globalThis.__emsOverdueSchedulerStarted) return;
    globalThis.__emsOverdueSchedulerStarted = true;

    const { checkAndNotifyOverdueParcels } = await import("./lib/scheduler");

    const { retryPendingWebhooks } = await import("./lib/webhook");
    const runCheck = () => {
      retryPendingWebhooks().catch(() => console.error("EMS: webhook retry failed"));
      checkAndNotifyOverdueParcels().catch(() => {
        // Keep background loop alive even if a run errors
      });
    };

    const timer = setInterval(runCheck, INTERVAL_MS);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
  }
}
