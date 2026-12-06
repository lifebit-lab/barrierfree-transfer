/* 利用者の確認報告の集計ロジック（サーバ・クライアント共用の純粋関数）。

   KVに原子的なインクリメントが無いため、集計は read-modify-write になり
   同一対象への同時報告で取りこぼし得る。そこで
     report:* レコード … 真実（1報告1件、追記のみ）
     agg:*    集計      … 読み取りを速くするキャッシュ
   と位置づけ、取りこぼしてもレコードから作り直せる構成にしている。 */

// KVのキー上限は512バイト。日本語は1文字3バイトになるため文字数ではなくバイト数で抑える
// （"report:" + 対象 + ":" + 時刻 + ":" + UUID で概ね58バイトを使う）
export const MAX_TARGET_BYTES = 400;

const VERDICTS = new Set(["ok", "ng"]);

/* 誤情報の報告の種別（指示書12.1）。どれも「案内と現地が違った」報告なので否定（ng）として数える。
   報告で確度を上げることはしない（src/lib/confidence.js）。 */
export const REPORT_KINDS = {
  wrong_car: "号車位置が違う",
  wrong_elevator: "エレベーターの位置が違う",
  wrong_exit: "出口の情報が違う",
  equipment_stopped: "設備が止まっている",
  route_blocked: "経路が通れない",
  outdated: "情報が古い",
  other: "その他",
};

// 自由記述の上限。個人情報を書かせない設計の一部として短く抑える
export const MAX_NOTE_LENGTH = 200;
const enc = new TextEncoder();
const dec = new TextDecoder();

/** UTF-8のバイト長で切り詰める。壊れた末尾文字は捨てる */
export function truncateBytes(s, max = MAX_TARGET_BYTES) {
  const b = enc.encode(s);
  if (b.length <= max) return s;
  return dec.decode(b.subarray(0, max)).replace(/�+$/, "");
}

export const emptyAgg = () => ({ ok: 0, ng: 0, updatedAt: null });

/**
 * 受信ボディを検証して正規化する。
 * 旧クライアントは transfer というキーで送るため、PWAのキャッシュが残っていても受け付ける。
 */
export function parseReport(body) {
  const raw = body?.target ?? body?.transfer;
  if (typeof raw !== "string") return { valid: false, error: "target が文字列でない" };
  const target = truncateBytes(raw.trim());
  if (!target) return { valid: false, error: "target が空" };
  if (body?.kind != null) {
    if (!Object.hasOwn(REPORT_KINDS, body.kind)) return { valid: false, error: "kind が不正" };
    if (body.note != null && typeof body.note !== "string") return { valid: false, error: "note が文字列でない" };
    const note = (body.note ?? "").trim().slice(0, MAX_NOTE_LENGTH) || null;
    return { valid: true, target, verdict: "ng", kind: body.kind, note };
  }
  if (!VERDICTS.has(body?.verdict)) return { valid: false, error: "verdict は ok か ng" };
  return { valid: true, target, verdict: body.verdict };
}

/** 集計に1件反映した新しい集計を返す（引数は変更しない） */
export function applyVerdict(agg, verdict, at, kind = null) {
  if (!VERDICTS.has(verdict)) throw new Error(`verdict が不正: ${verdict}`);
  const base = { ...emptyAgg(), ...(agg ?? {}) };
  // 壊れた値が入っていても0に倒して数え直す
  const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  const out = { ...base, [verdict]: count(base[verdict]) + 1, updatedAt: at };
  // 種別ごとの件数。管理者が何を確かめに行けばよいか分かるように
  if (kind) {
    const kinds = base.kinds && typeof base.kinds === "object" ? base.kinds : {};
    out.kinds = { ...kinds, [kind]: count(kinds[kind]) + 1 };
  }
  return out;
}

export const reportKey = (target, stamp, uuid) => `report:${target}:${stamp}:${uuid}`;
export const aggKey = (target) => `agg:${target}`;

// 1リクエストで問い合わせられる対象の上限（1経路の乗換数に対して十分な余裕）
export const MAX_TARGETS = 20;

/** クエリの target パラメータ（複数指定可）を正規化する */
export function parseTargets(params) {
  const raw = params.getAll("target");
  if (raw.length === 0) return { valid: false, error: "target が無い" };
  if (raw.length > MAX_TARGETS) return { valid: false, error: `target は${MAX_TARGETS}件まで` };
  const targets = [...new Set(raw.map((s) => truncateBytes(String(s).trim())).filter(Boolean))];
  if (targets.length === 0) return { valid: false, error: "target が空" };
  return { valid: true, targets };
}

/** 欠けた項目や壊れた値を0に倒した集計を返す */
export function normalizeAgg(agg) {
  const n = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  return { ...emptyAgg(), ...(agg ?? {}), ok: n(agg?.ok), ng: n(agg?.ng) };
}

/** 集計が無い対象は0件として扱う（画面側で未定義を気にしなくて済むように） */
export const aggFor = (aggs, target) => normalizeAgg(aggs?.[target]);
