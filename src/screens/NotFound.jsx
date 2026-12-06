import { href } from "../lib/hashRoute";
import Shell, { Back } from "./Shell";

/* 古いURLや手入力で、存在しない駅・経路を開いたとき。推測で別の駅を出さない */
export default function NotFound() {
  return (
    <Shell>
      <Back to={href.home()} label="駅をさがす" />
      <h1 style={{ fontSize: 22, fontWeight: 800 }}>この案内は見つかりませんでした</h1>
      <p style={{ fontSize: 14, lineHeight: 1.7 }}>
        データの更新で、駅や経路の名前が変わった可能性があります。駅名から探し直してください。
      </p>
    </Shell>
  );
}
