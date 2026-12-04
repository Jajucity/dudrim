// ==두드림 모드==
// @이름 넓은 판정 (연습용)
// @버전 1.0
// @만든이 두드림
// @설명 판정 폭을 넓혀요: 완벽 ±60ms, 좋음 ±110ms, 아쉬움 ±150ms (원래 ±40·80·120ms). 어려운 노래를 연습할 때 써요.
// @게임 1.4.0
// ==/두드림 모드==

// 깊은 개조 예시: 게임 파일(game.js)의 판정 표 글을 찾아서 바꿔요.
// 두드림이 업데이트되어 이 글이 바뀌면, 이 모드만 '맞지 않아 꺼짐' 이 되고 게임은 그대로 켜져요.
dudrim.patch("game.js", '{ key: "perfect", name: "완벽", win: 0.040,', '{ key: "perfect", name: "완벽", win: 0.060,');
dudrim.patch("game.js", '{ key: "good", name: "좋음", win: 0.080,', '{ key: "good", name: "좋음", win: 0.110,');
dudrim.patch("game.js", '{ key: "ok", name: "아쉬움", win: 0.120,', '{ key: "ok", name: "아쉬움", win: 0.150,');
// 판정 표와 따로, '이보다 멀면 헛누름·놓침' 으로 보는 폭도 같이 넓혀야 아쉬움 ±150ms 가 돼요
dudrim.patch("game.js", "const WIN_OK = 0.120;", "const WIN_OK = 0.150;");

dudrim.on("start", () => { dudrim.toast("넓은 판정 모드가 켜져 있어요 (연습용)", 2500); });
