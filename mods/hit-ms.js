// ==두드림 모드==
// @이름 빠름·느림 ms 보기
// @버전 1.0
// @만든이 두드림
// @설명 칠 때마다 몇 ms 빠르거나 늦었는지 노트 창 옆에 숫자로 보여 주고, 이번 판 평균도 알려 줘요. 박자 맞추기에 좋아요.
// @게임 1.4.0
// ==/두드림 모드==

dudrim.setting("avg", { type: "toggle", label: "이번 판 평균도 보기", default: true });

let last = null, sum = 0, n = 0;
dudrim.on("start", () => { last = null; sum = 0; n = 0; });
dudrim.on("hit", (h) => {
  if (h.judge === "miss" || h.auto || h.tail) return;     // 놓침·자동 연주·긴 노트 끝은 빼요
  last = { ms: h.ms, at: performance.now() };
  sum += h.ms; n++;
});
dudrim.on("frame", (ctx, game, info) => {
  const f = info.field, x = f.x + f.w + 28, y = f.lineY;
  ctx.textAlign = "left";
  if (last && performance.now() - last.at < 700) {
    const ms = Math.round(last.ms);
    ctx.globalAlpha = 1 - (performance.now() - last.at) / 900;
    ctx.fillStyle = Math.abs(ms) <= 20 ? "#78f0ff" : ms > 0 ? "#ffb36b" : "#8fb4ff";
    ctx.font = '800 30px "Malgun Gothic", sans-serif';
    ctx.fillText((ms > 0 ? "+" : "") + ms + "ms " + (ms > 0 ? "늦게" : ms < 0 ? "빠르게" : ""), x, y);
  }
  if (dudrim.get("avg") && n >= 5) {
    const avg = Math.round(sum / n);
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = "#e6e9f2";
    ctx.font = '600 16px "Malgun Gothic", sans-serif';
    ctx.fillText("평균 " + (avg > 0 ? "+" : "") + avg + "ms (" + n + "번)", x, y + 28);
  }
});
dudrim.on("end", () => {
  if (n >= 10) {
    const avg = Math.round(sum / n);
    if (Math.abs(avg) >= 15) dudrim.toast("이번 판은 평균 " + Math.abs(avg) + "ms " + (avg > 0 ? "늦게" : "빠르게") + " 쳤어요. 설정의 박자 맞추기를 해 보세요", 6000);
  }
});
