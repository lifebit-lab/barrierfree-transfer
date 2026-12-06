/* 設備の図記号（JIS Z8210 の形を線画で簡略化したもの）。
   意味は必ず隣の文字で伝えるので、図記号は読み上げから外す。 */

const PATHS = {
  // エレベーター：箱と上下の三角
  elevator: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="1.5" />
      <path d="M9 10l3-3 3 3M9 14l3 3 3-3" />
    </>
  ),
  // 改札：両側の機械と通路
  gate: (
    <>
      <path d="M4 20V8h4v12M16 20V8h4v12" />
      <path d="M8 12h8" strokeDasharray="2 2" />
    </>
  ),
  // 出口：枠から外へ向かう矢印
  exit: (
    <>
      <path d="M13 4H5v16h8" />
      <path d="M10 12h10M16 8l4 4-4 4" />
    </>
  ),
  // ホーム：電車の正面
  platform: (
    <>
      <rect x="5" y="3" width="14" height="14" rx="3" />
      <path d="M5 11h14M9 21l1.5-4M15 21l-1.5-4" />
      <circle cx="9" cy="14" r=".6" />
      <circle cx="15" cy="14" r=".6" />
    </>
  ),
  // 通路など
  other: <circle cx="12" cy="12" r="3" />,
};

export default function Pictogram({ kind, size = 22 }) {
  const body = PATHS[kind] ?? PATHS.other;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {body}
    </svg>
  );
}
