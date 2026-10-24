import { useEffect, useState } from "react";

/* 画面の切り替えを URL の # 以降で表す。ルーターは入れない（新しい依存を増やさない）。
   戻る操作が効き、URLを共有すれば同じ画面が開く。

   #/                         トップ
   #/s/<駅ID>                 駅詳細
   #/s/<駅ID>/exit/<経路ID>   出口案内
   #/s/<駅ID>/car/<ホームID>  号車案内
   #/sources                  情報の出典
   #/transfer                 乗換を調べる（都営内のみ） */

const enc = encodeURIComponent;

export function parseHash(hash) {
  const parts = String(hash ?? "").replace(/^#\/?/, "").split("/").filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return null; }
  });
  if (parts.includes(null)) return { name: "home" };
  const [a, sid, kind, id] = parts;
  if (a === "s" && sid) {
    if (kind === "exit" && id) return { name: "exit", stationId: sid, routeId: id };
    if (kind === "car" && id) return { name: "car", stationId: sid, platformId: id };
    if (!kind) return { name: "station", stationId: sid };
  }
  if (a === "sources" && !sid) return { name: "sources" };
  if (a === "transfer" && !sid) return { name: "transfer" };
  return { name: "home" };
}

export const href = {
  home: () => "#/",
  station: (sid) => `#/s/${enc(sid)}`,
  exit: (sid, routeId) => `#/s/${enc(sid)}/exit/${enc(routeId)}`,
  car: (sid, platformId) => `#/s/${enc(sid)}/car/${enc(platformId)}`,
  sources: () => "#/sources",
  transfer: () => "#/transfer",
};

/** 今の画面。hashchange で追随する */
export function useHashRoute() {
  const [route, setRoute] = useState(() => parseHash(typeof location === "undefined" ? "" : location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}
