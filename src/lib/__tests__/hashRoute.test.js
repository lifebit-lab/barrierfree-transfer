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
