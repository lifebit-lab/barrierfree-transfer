import { useEffect, useState } from "react";

/* 当日の停止情報（/api/live）。取れないことは保存済みの案内を止める理由にならない。
   取れなかったときは「確認できない」と出し、停止が無いと見なさない（指示書10）。 */
export function useLive(enabled) {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [live, setLive] = useState({ state: "idle" });

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);

  useEffect(() => {
    if (!enabled || !online) return;
    let alive = true;
    setLive({ state: "loading" });
    fetch("/api/live")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => { if (alive) setLive({ state: "ready", ...d }); })
      .catch(() => { if (alive) setLive({ state: "error" }); });
    return () => { alive = false; };
  }, [enabled, online]);

  if (!online) return { state: "offline" };
  // 停止情報だけが取れなかった部分失敗は、取れなかったのと同じに扱う
  if (live.state === "ready" && (live.missing ?? []).includes("evOutages")) return { ...live, state: "error" };
  return live;
}
