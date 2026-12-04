// ==두드림 모드==
// @이름 콤보 크게 보기
// @버전 1.0
// @만든이 두드림
// @설명 노트 창 옆에 지금 콤보를 크게 보여 줘요. 색·크기·자리는 모드 칸에서 바꿔요.
// @게임 1.4.0
// ==/두드림 모드==

dudrim.setting("color", { type: "color", label: "글자 색", default: "#ffd166" });
dudrim.setting("size", { type: "range", label: "글자 크기", default: 72, min: 36, max: 140, step: 4 });
dudrim.setting("side", { type: "choice", label: "자리", default: "left", choices: [["left", "노트 창 왼쪽"], ["right", "노트 창 오른쪽"]] });
dudrim.setting("from", { type: "number", label: "몇 콤보부터 보일까요", default: 5, min: 1, max: 100, step: 1 });

let pop = 0;      // 콤보가 오를 때 잠깐 커지기
dudrim.on("hit", (h) => { if (h.judge !== "miss") pop = 1; });

dudrim.on("frame", (ctx, game, info) => {
  if (info.combo < (Number(dudrim.get("from")) || 1)) return;
  const f = info.field, size = Number(dudrim.get("size")) || 72;
  const right = dudrim.get("side") === "right";
  const x = right ? f.x + f.w + 36 : f.x - 36;
  const y = info.h * 0.48;
  const s = size * (1 + 0.18 * pop);
  pop *= 0.82;
  ctx.textAlign = right ? "left" : "right";
  ctx.fillStyle = dudrim.get("color");
  ctx.globalAlpha = 0.85;
  ctx.font = "800 " + Math.round(s) + 'px "Malgun Gothic", sans-serif';
  ctx.fillText(String(info.combo), x, y);
  ctx.globalAlpha = 0.7;
  ctx.font = '700 20px "Malgun Gothic", sans-serif';
  ctx.fillText("콤보", x, y + 34);
});
