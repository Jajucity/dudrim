// ==두드림 모드==
// @이름 노트 거울
// @버전 1.0
// @만든이 두드림
// @설명 노트 줄을 좌우로 뒤집어요 (4줄이면 D↔K, F↔J). 익숙한 노래를 새롭게 연습할 때 좋아요.
// @게임 1.4.0
// ==/두드림 모드==

// 게임을 시작하기 바로 전에 판을 받아서 줄 번호를 뒤집어요 (저장된 판은 그대로)
dudrim.setting("on", { type: "toggle", label: "거울 켜기", default: true, hint: "끄면 원래 판으로 해요" });

dudrim.on("chart", (chart, info) => {
  if (!dudrim.get("on")) return;
  for (const key in chart.charts) {
    for (const n of chart.charts[key].notes) n[1] = info.lanes - 1 - n[1];
  }
});
