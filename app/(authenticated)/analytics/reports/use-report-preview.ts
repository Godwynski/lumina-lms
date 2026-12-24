import { useEffect, useState } from "react";
import { requestReport } from "@/lib/actions/reports";
import type { ReportConfig, ReportResult } from "@/lib/report-builder";

/** Two reports with the same key show the same rows: titles, charts and section order do not change the data. */
export function previewKeyFor(config: ReportConfig) {
  return JSON.stringify({
    ...config, title: "Preview",
    sections: config.sections.map(section => ({ ...section, display: "table" })).sort((a, b) => a.id.localeCompare(b.id)),
  });
}

type Preview = { key: string; request?: ReportConfig; report?: ReportResult; error?: string };

/**
 * Loads `config`'s rows 300 ms after its last change. `latest` is the newest answer, which can stay on screen
 * while a new one loads; `current` is set only when that answer fits `config`.
 */
export function useReportPreview(config: ReportConfig, fullConfig: ReportConfig, enabled: boolean) {
  const [latest, setLatest] = useState<Preview>();
  const [attempt, setAttempt] = useState(0);
  const key = previewKeyFor(config);
  // One section's rows are already part of the full report's answer.
  const current = latest?.key === key || (latest?.report && latest.key === previewKeyFor(fullConfig)) ? latest : undefined;
  const isLoading = enabled && !current;

  useEffect(() => {
    if (!isLoading) return;
    let stale = false;
    const timer = setTimeout(async () => {
      let next: Preview = { key, error: "Could not load the preview. Try again." };
      try {
        const request: ReportConfig = JSON.parse(key);
        const response = await requestReport(request);
        next = response.success ? { key, request, report: response.report } : { key, error: response.error };
      } catch {
        // Keeps the general message.
      }
      if (!stale) setLatest(next);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [isLoading, key, attempt]);

  return {
    latest,
    current,
    isLoading,
    clear: () => setLatest(undefined),
    retry: () => {
      setLatest(undefined);
      setAttempt(attempt + 1);
    },
  };
}
