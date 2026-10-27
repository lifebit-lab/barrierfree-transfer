import { describe, it, expect } from "vitest";
import { parseHash, href } from "../hashRoute";

describe("parseHash", () => {
  it.each([
    ["", { name: "home" }],
    ["#/", { name: "home" }],
    ["#/sources", { name: "sources" }],
    ["#/transfer", { name: "transfer" }],
  ])("%s", (h, want) => expect(parseHash(h)).toEqual(want));

  it("作ったURLを読み戻せる（日本語やコロンを含むIDでも）", () => {
    const sid = "toei:馬込";
    const rid = "toei:馬込:A:ホーム>toei:馬込::exit:A3";
    expect(parseHash(href.station(sid))).toEqual({ name: "station", stationId: sid });
    expect(parseHash(href.exit(sid, rid))).toEqual({ name: "exit", stationId: sid, routeId: rid });
    expect(parseHash(href.car(sid, "p/1"))).toEqual({ name: "car", stationId: sid, platformId: "p/1" });
  });

  it.each(["#/unknown", "#/s", "#/s/x/exit", "#/s/x/other/y", "#/sources/x", "#/s/%E0%A4%A"])(
    "知らない形・壊れたURL（%s）はトップに倒す", (h) => {
      expect(parseHash(h)).toEqual({ name: "home" });
    });
});

describe("行程の画面（#/go/出発駅/到着駅?p=対象）", () => {
  it("作ったURLを読み戻せる（駅IDの日本語・コロンも）", () => {
    expect(parseHash(href.go("metro:外苑前", "metro:渋谷", "baby")))
      .toEqual({ name: "go", fromId: "metro:外苑前", toId: "metro:渋谷", profile: "baby" });
  });

  it("対象を省くと車椅子（既定）", () => {
    expect(href.go("toei:馬込", "toei:浅草橋")).toBe(`#/go/${encodeURIComponent("toei:馬込")}/${encodeURIComponent("toei:浅草橋")}`);
    expect(parseHash(href.go("toei:馬込", "toei:浅草橋")).profile).toBe("wheel");
  });

  it("知らない対象は車椅子に倒す", () => {
    expect(parseHash("#/go/a/b?p=robot").profile).toBe("wheel");
    expect(parseHash("#/go/a/b?p=").profile).toBe("wheel");
  });

  it.each(["#/go", "#/go/a", "#/go/a/b/c", "#/go//b"])("形が違う（%s）はトップに倒す", (h) => {
    expect(parseHash(h)).toEqual({ name: "home" });
  });

  it("対象の指定は、ほかの画面のURLを壊さない", () => {
    expect(parseHash("#/sources?p=baby")).toEqual({ name: "sources" });
  });
});
