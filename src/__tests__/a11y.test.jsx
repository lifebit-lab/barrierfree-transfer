/** @vitest-environment jsdom */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import TransferScreen from "../screens/TransferScreen";
import HomeScreen from "../screens/HomeScreen";
import StationScreen from "../screens/StationScreen";
import ExitScreen from "../screens/ExitScreen";
import CarScreen from "../screens/CarScreen";
import SourcesScreen from "../screens/SourcesScreen";
import JourneyScreen from "../screens/JourneyScreen";
import graph from "../data/station-graph.json";
import { T, CONF, S, CONF5_COLOR } from "../tokens";

afterEach(cleanup);
beforeEach(() => {
  sessionStorage.clear();
  globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true, json: async () => ({}) }));
});

/* 利用者に移動や視覚の制約がある前提のアプリなので、
   アクセシビリティは目視確認に頼らず検査で固定する。 */

/* 全画面に同じ検査をかける。経路が有る駅・無い駅の両方を含める
   （情報が無いときの表示でも崩れないこと）。 */
const live = { state: "ready", evOutages: [], fetchedAt: "2026-10-25T01:00:00Z" };
const platformRoute = graph.exitRoutes.find((r) => r.id.includes(":platform>") || r.fromNodeId.endsWith(":ホーム"));
const noRoute = graph.stations.find((s) => !graph.exitRoutes.some((r) => r.stationId === s.id));
const SCREENS = [
  ["乗換", () => <TransferScreen />],
  ["トップ", () => <HomeScreen graph={graph} />],
  ["駅詳細（経路あり）", () => <StationScreen graph={graph} stationId="toei:馬込" live={live} />],
  ["駅詳細（経路なし）", () => <StationScreen graph={graph} stationId={noRoute.id} live={{ state: "error" }} />],
  ["出口案内", () => <ExitScreen graph={graph} stationId={platformRoute.stationId} routeId={platformRoute.id} live={live} />],
  ["号車案内", () => <CarScreen graph={graph} stationId="toei:馬込" platformId="toei:馬込:A:platform" />],
  ["出典", () => <SourcesScreen graph={graph} />],
  ["行程（乗車1回）", () => <JourneyScreen graph={graph} fromId="toei:馬込" toId="toei:浅草橋" profile="wheel" live={live} />],
  ["行程（乗換あり）", () => <JourneyScreen graph={graph} fromId="toei:馬込" toId="toei:本郷三丁目" profile="baby" live={live} />],
  ["行程（案内できない）", () => <JourneyScreen graph={graph} fromId="toei:馬込" toId="toei:馬込" profile="slow" live={live} />],
];
const App = TransferScreen;

describe.each(SCREENS)("%s: 見出しと構造", (_n, view) => {
  it("h1がちょうど1つある", () => {
    const { container } = render(view());
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });

  it("見出しの階層が飛んでいない", () => {
    const { container } = render(view());
    const levels = [...container.querySelectorAll("h1,h2,h3,h4,h5,h6")]
      .map((h) => Number(h.tagName[1]));
    for (let i = 1; i < levels.length; i++)
      expect(levels[i] - levels[i - 1], `${levels[i - 1]}→${levels[i]}`).toBeLessThanOrEqual(1);
  });
});

describe.each(SCREENS)("%s: 操作要素に名前がある", (name, view) => {
  it("すべてのボタンが読み上げ可能な名前を持つ", () => {
    const { container } = render(view());
    const unnamed = [...container.querySelectorAll("button")].filter((b) => {
      const name = (b.getAttribute("aria-label") ?? "") + b.textContent.trim();
      return !name;
    });
    expect(unnamed.map((b) => b.outerHTML.slice(0, 80))).toEqual([]);
  });

  it("すべての入力がラベルと結び付いている", () => {
    const { container } = render(view());
    for (const input of container.querySelectorAll("input,select,textarea")) {
      const id = input.getAttribute("id");
      const labelled = (id && container.querySelector(`label[for="${id}"]`))
        || input.getAttribute("aria-label")
        || input.getAttribute("aria-labelledby");
      expect(labelled, input.outerHTML.slice(0, 80)).toBeTruthy();
    }
  });

  it.runIf(name === "乗換")("アイコンだけのボタンにaria-labelがある", () => {
    render(<App />);
    expect(screen.getByLabelText("出発と到着を入れ替え")).toBeTruthy();
  });
});

describe.each(SCREENS)("%s: aria参照の整合", (_n, view) => {
  it("aria-controls / aria-labelledby / aria-describedby が実在の要素を指す", () => {
    const { container } = render(view());
    for (const attr of ["aria-controls", "aria-labelledby", "aria-describedby"]) {
      for (const el of container.querySelectorAll(`[${attr}]`)) {
        for (const id of el.getAttribute(attr).split(/\s+/).filter(Boolean)) {
          // 開いていない候補一覧など、未表示の参照先は許容する
          const target = container.ownerDocument.getElementById(id);
          if (el.getAttribute("aria-expanded") === "false") continue;
          expect(target, `${attr}=${id}`).toBeTruthy();
        }
      }
    }
  });

  it("装飾アイコンは読み上げから除外されている", () => {
    const { container } = render(view());
    const svgs = [...container.querySelectorAll("svg")];
    expect(svgs.length).toBeGreaterThan(0);
    const exposed = svgs.filter(
      (s) => s.getAttribute("aria-hidden") !== "true" && !s.closest("[aria-hidden='true']"),
    );
    // 意味を持つアイコンは0件（文言で伝えている）
    expect(exposed.map((s) => s.outerHTML.slice(0, 60))).toEqual([]);
  });
});

describe("動的な変化の読み上げ", () => {
  it("運行・EV情報の領域がライブリージョンになっている", () => {
    const { container } = render(<App />);
    expect(container.querySelector('[role="status"][aria-live="polite"]')).toBeTruthy();
  });
});

describe.each(SCREENS)("%s: タップ領域", (_n, view) => {
  /* 運動機能に制約のある利用者が主な対象なので44pxを下回らせない。
     高さを明示していない要素はパディング依存で崩れやすいため、
     height か minHeight の指定を必須にする。 */
  const tooSmall = (container) => {
    const out = [];
    /* 対象は操作部品と、ボタン風にスタイルされたリンク。
       文章中のインラインリンク（出典一覧など）は WCAG 2.5.8 の対象外。 */
    const targets = [
      ...container.querySelectorAll("button,input,textarea"),
      ...[...container.querySelectorAll("a[href]")].filter((a) =>
        /border-radius/.test(a.getAttribute("style") ?? "")),
    ];
    for (const el of targets) {
      // ラベルで包んだラジオボタンは、ラベル全体が押せる範囲になる。ラベルの高さで見る
      const wrap = el.type === "radio" ? el.closest("label") : null;
      const st = (wrap ?? el).getAttribute("style") ?? "";
      const h = /(?:^|;)\s*(?:min-)?height:\s*(\d+(?:\.\d+)?)px/.exec(st);
      if (!h || Number(h[1]) < 44) {
        const name = (el.getAttribute("aria-label") ?? el.textContent.trim()).slice(0, 24);
        out.push(`${el.tagName} "${name}" height=${h?.[1] ?? "指定なし"}`);
      }
    }
    return out;
  };

  it("初期表示の操作要素が44px以上", () => {
    expect(tooSmall(render(view()).container)).toEqual([]);
  });

  it("詳細を開いた後の操作要素も44px以上", () => {
    // 報告ボタンは詳細の中にあり、開かないと検査をすり抜ける
    const { container } = render(view());
    // fireEvent で押す（素の click() では React の再描画が反映されず、開いた中身を検査できない）
    for (const b of container.querySelectorAll('button[aria-expanded="false"]')) fireEvent.click(b);
    expect(container.querySelectorAll('button[aria-expanded="false"]').length).toBe(0);
    expect(tooSmall(container)).toEqual([]);
  });
});

/* 配色のコントラスト。確信度の色は意味を担うため、
   見分けがつかないと情報として機能しない。 */
const srgb = (c) => {
  const v = parseInt(c, 16) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex) => {
  const h = hex.replace("#", "");
  return 0.2126 * srgb(h.slice(0, 2)) + 0.7152 * srgb(h.slice(2, 4)) + 0.0722 * srgb(h.slice(4, 6));
};
const contrast = (a, b) => {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

describe("配色のコントラスト", () => {
  it("本文の文字色が背景に対して WCAG AA（4.5:1）を満たす", () => {
    expect(contrast(T.ink, T.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(T.ink, T.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("補助的な文字色が大きめ文字の基準（3:1）を満たす", () => {
    expect(contrast(T.soft, T.card)).toBeGreaterThanOrEqual(3);
  });

  it.each(Object.entries(CONF))(
    "確信度 %s の色が白地で3:1以上（意味を担う色なので見分けられること）",
    (_level, k) => {
      expect(contrast(k.c, T.card)).toBeGreaterThanOrEqual(3);
    },
  );

  it("確信度の色どうしが互いに区別できる", () => {
    const colors = Object.values(CONF).map((k) => k.c);
    for (let i = 0; i < colors.length; i++)
      for (let j = i + 1; j < colors.length; j++)
        expect(colors[i]).not.toBe(colors[j]);
  });

  it("警告色が白地で3:1以上", () => {
    expect(contrast(T.alert, T.card)).toBeGreaterThanOrEqual(3);
    expect(contrast(T.check, T.card)).toBeGreaterThanOrEqual(3);
  });
});

describe("色だけに頼らない", () => {
  it("確信度は色に加えて文字でも示される", () => {
    // 色覚特性があっても確信度が分かるように、記号とラベルを併記している
    for (const k of Object.values(CONF)) {
      expect(k.label).toBeTruthy();
      expect(k.dot).toBeTruthy();
    }
  });
});

describe("駅構内案内の配色（DESIGN.md）", () => {
  it("本文と補助の文字が背景に対して 4.5:1 以上", () => {
    for (const bg of [S.bg, S.surface]) {
      expect(contrast(S.ink, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(S.soft, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("出口の札の文字が黄色地に対して 4.5:1 以上", () => {
    expect(contrast(S.ink, S.exit)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.entries(CONF5_COLOR))("確度 %s の帯が背景に対して 3:1 以上", (_l, c) => {
    expect(contrast(c, S.bg)).toBeGreaterThanOrEqual(3);
  });

  it("確度5段階の色がすべて異なる", () => {
    expect(new Set(Object.values(CONF5_COLOR)).size).toBe(5);
  });

  it("停止の警告色が背景に対して 4.5:1 以上（文字に使うため）", () => {
    expect(contrast(S.alert, S.bg)).toBeGreaterThanOrEqual(4.5);
  });
});
