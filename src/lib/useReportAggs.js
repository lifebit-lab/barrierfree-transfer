import { useEffect, useState } from "react";
import { MAX_TARGETS } from "./reports";

/* 報告の集計（/api/confidence）。取れなくても案内はそのまま出す（下げる判断ができないだけ）。 */
export function useReportAggs(targets) {
  const [aggs, setAggs] = useState({});
  const key = targets.slice(0, MAX_TARGETS).join("\n");
  useEffect(() => {
    if (!key || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    let alive = true;
    const q = key.split("\n").map((t) => `target=${encodeURIComponent(t)}`).join("&");
    fetch(`/api/confidence?${q}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d?.aggs) setAggs(d.aggs); })
      .catch(() => {});
    return () => { alive = false; };
  }, [key]);
  return aggs;
}
