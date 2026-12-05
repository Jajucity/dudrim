# 두드림 모드 설명서 (두드림 {{버전}})

> 이 글은 **AI 에게 주는 설명서**예요. 이 글을 통째로 AI 에게 붙여 넣고 "이런 모드를 만들어 줘" 라고 말하면, AI 가 두드림 모드 파일을 만들어 줘요.
> 받은 코드는 두드림의 **모드** 단추 → **새 모드 만들기** 에 통째로 붙여 넣고 **저장하고 다시 켜기** 를 누르면 돼요.

---

## AI 에게: 이렇게 답해 주세요

1. 사용자가 말한 기능을 하는 **두드림 모드 파일 하나**를 만들어요. 답에는 **완성된 파일 전체**를 코드 블록 하나로 주세요 (조각이나 "여기에 이어 붙이세요" 금지).
2. 파일 맨 위에는 꼭 아래 같은 **머리말**을 넣어요. 이름·설명은 한국어로 짧게.
3. 되도록 **쉬운 모드**(아래 `dudrim.on` 이벤트 · `dudrim.setting` · `dudrim.css` · `dudrim.button`)로 만들어요. 쉬운 모드는 게임이 업데이트돼도 그대로 돌아가요.
4. 쉬운 모드로 안 되는 것(게임 규칙·화면 구조·점수 계산 자체를 바꾸기)만 **깊은 개조**(`dudrim.patch`)로 해요. 깊은 개조는 게임 소스의 글을 정확히 찾아 바꾸는 것이라 **사용자가 준 소스 파일의 글을 그대로 복사**해서 써야 해요. 소스를 받지 못했으면 사용자에게 모드 칸의 **깊은 개조용 게임 소스 받기** 에서 필요한 파일을 달라고 하세요. 소스를 보지 않고 찾을 글을 짐작해서 쓰지 마세요.
5. 다른 사이트로 무언가를 보내거나, 노래를 지우거나, 사용자 몰래 무언가를 하는 코드는 넣지 마세요.
6. 사용자는 코딩을 몰라요. 코드 아래에 **넣는 방법**(모드 → 새 모드 만들기 → 붙여 넣기 → 저장하고 다시 켜기)과 **모드가 하는 일**을 쉬운 한국어로 두세 줄 적어 주세요.

---

## 모드 파일 모양

```js
// ==두드림 모드==
// @이름 완벽 세기
// @버전 1.0
// @만든이 나
// @설명 완벽을 칠 때마다 세서 게임이 끝나면 알려 줘요
// @게임 1.4.0
// ==/두드림 모드==

let perfect = 0;
dudrim.on("start", () => { perfect = 0; });
dudrim.on("hit", (h) => { if (h.judge === "perfect") perfect++; });
dudrim.on("end", () => { dudrim.toast("이번 판 완벽 " + perfect + "번!"); });
```

- 머리말 칸: `@이름` `@버전` `@만든이` `@설명` (영어 `@name` `@version` `@author` `@description` 도 됨), `@게임`(이 모드가 돌아가는 가장 낮은 두드림 버전, 없어도 됨), `@순서`(여러 모드가 같은 곳을 깊은 개조할 때 작은 숫자가 먼저, 없으면 넣은 차례).
- 파일은 자바스크립트(브라우저)예요. 모드 코드 안에서 **`dudrim`** 이 모드 도구예요.
- **맨 위(바깥)에서는 등록만** 해요: `dudrim.on` · `dudrim.patch` · `dudrim.css` · `dudrim.setting` · `dudrim.button`. 화면을 만지는 일은 `ready` 이벤트 안에서 하세요 (맨 위가 돌 때는 아직 게임 화면이 없어요).
- 모드는 두드림을 켤 때 한 번 읽어요. 모드를 고치거나 켜고 끄면 **다시 켜기**(새로 고침)를 해야 적용돼요.
- 오류가 나면 그 모드만 꺼지고 모드 칸에 **몇 번째 줄**에서 무슨 오류인지 나와요. 게임 중 오류는 '마지막 오류' 로 나와요.

---

## 쉬운 모드: 이벤트 `dudrim.on(이름, 함수)`

| 이벤트 | 언제 | 함수가 받는 것 |
|---|---|---|
| `ready` | 두드림 화면이 다 켜졌을 때 (한 번) | `app` (화면 상태, 아래 '속 값') |
| `songs` | 노래 목록을 불러왔을 때 | `songs` 배열 (노래마다 `id` `title` `artist` `bpm` `dur` `levels` …) |
| `chart` | 게임을 시작하기 바로 전 (판 고치기) | `chart` (아래 '판 모양', 사본이라 마음대로 고쳐도 됨), `info` = `{ song, diff, lanes, auto }` · 고친 판을 돌려줘도 되고 그 자리에서 고쳐도 됨 · **대결에서는 안 나와요** (모두 같은 노트여야 해서) |
| `start` | 게임이 시작됐을 때 | `game` (게임 속 값), `info` = `{ song, diff, lanes, auto, title, level, battle }` · `battle` = 대결이면 `true` (대결은 `song.id` 가 `null` · 팀전·파티에서 악기를 고르면 그 악기의 판) |
| `frame` | 게임 화면을 한 번 그릴 때마다 (1초에 60번 쯤) | `ctx` (캔버스 2D, 화면 좌표 그대로), `game`, `info` = `{ t, w, h, paused, combo, score, field }` |
| `hit` | 판정이 날 때마다 | `h` = `{ judge, name, lane, ms, tail, combo, score, auto }` |
| `pause` / `resume` | 멈춤 / 계속 (대결은 멈추지 않아서 안 나와요) | `game` |
| `end` | 끝까지 해서 결과 화면이 나올 때 (대결은 대결 결과 화면이라 안 나와요) | `result` = `{ score, acc, combo, counts, total, full, allperfect, grade, … }`, `info` = `{ song, diff, lanes, auto }` |
| `quit` | 게임을 그만두거나 결과 화면에서 목록으로 돌아갈 때 (대결은 내 판이 끝날 때) | 없음 |
| `key` | 키를 누를 때 (게임·화면보다 먼저) | `e` (키보드 이벤트, `e.code` 예: `"KeyA"` `"Space"`), `screen` (지금 화면 이름) · **`true` 를 돌려주면 그 키는 게임·화면에 안 감** |
| `setting` | 이 모드의 설정을 사용자가 바꿨을 때 | `key`, `value` |

자세한 값:
- `h.judge`: `"perfect"`(완벽) `"good"`(좋음) `"ok"`(아쉬움) `"miss"`(놓침). `h.name` = 화면 글자. `h.lane` = 줄 번호 (왼쪽 0부터). `h.ms` = 몇 ms 어긋났는지 (+ 늦게, − 빠르게, 놓침은 0). `h.tail` = 긴 노트 끝 판정이면 `true`. `h.auto` = 자동 연주면 `true`.
- `info.field` (frame): 노트 창 `{ x, w, laneW, lineY, lanes }` — `x` 왼쪽 끝, `w` 너비, `laneW` 줄 하나 너비, `lineY` 판정선 높이. `info.t` = 노래 시간(초), `w`·`h` = 화면 크기(CSS 픽셀).
- `frame` 에서 그린 것은 게임 그림 **위에** 덮여요. 노트를 가리지 않게 노트 창 바깥(`field.x` 왼쪽·`field.x + field.w` 오른쪽)에 그리거나 투명하게 그리세요. `ctx` 상태는 모드가 끝나면 되돌아가요.
- `screen` 이름: `home`(노래 목록) `game` `pause` `result` `settings` `mods` 등. 대결 창은 `b-out`(방 밖) `b-lobby`(방) `b-quit`(그만하기 묻기) `b-result`(대결 결과). 노트 코드 창은 `code`, 노트 모양 그리기 창은 `draw`, 노트 다시 만들기 창은 `remake`.
- **대결**(위쪽 '대결' 단추, 최대 6명)에서도 모드는 그대로 돌아가요. 모드를 켠 사람은 친구 화면에 🔧 표시가 나와요. 점수에 유리하게 바꾸는 모드는 친구와 미리 이야기하고 켜 주세요.
- 대결 방식(1.7.0): 개인전 · 팀전(빨강·파랑, 팀 점수 = 팀원 점수 평균) · 파티(모두 한 편, 점수 합 → 순위표). 팀전·파티는 각자 악기(드럼·베이스·기타·건반·보컬·전체)를 골라 그 악기의 판으로 쳐요. 아이템(방장이 켜고 끔)은 콤보를 이으면 하나 생기고 스페이스로 써요 (방패·총·커튼·빨라지기·흔들기·점수 두 배·거울·점수 뺏기·점수 바꾸기). 아이템·팀전·파티는 방에 있는 모두가 1.7.0 이상이어야 해요. 순위에 쓰는 점수 = 게임 점수 + 아이템 점수(방장이 셈).

### 판 모양 (`chart`)
```js
{
  bpm: 128, lanes: 4, beats: [초, …], bars: [마디 첫 박 초, …],
  charts: {
    easy:   { name: "쉬움", level: 3, notes: [[시간초, 줄, 끝초], …] },
    normal: { … }, hard: { … }, expert: { … }
  }
}
```
- 노트 하나 = `[시간(초), 줄(0부터), 끝(초)]`. 끝이 `0` 이면 짧은 노트, 0보다 크면 그때까지 누르는 **긴 노트**.
- 줄 수는 `info.lanes` (4~7). 줄을 바꿀 때는 0 ~ `lanes - 1` 안에서.
- 노트를 빼거나 넣어도 돼요 (시간 차례대로가 아니어도 게임이 맞춰요). 판은 그 판에서만 바뀌고 저장된 판은 그대로예요.

### 그 밖의 도구
- `dudrim.setting(이름, { type, label, default, … })`: 모드 칸의 이 모드 카드에 설정을 만들어요. `type`: `"toggle"`(켜고 끄기) `"range"`(막대, `min` `max` `step`) `"number"` `"choice"`(`choices: [[값, "보이는 글"], …]`) `"color"`(`"#rrggbb"`) `"text"`. `hint` = 작은 설명.
- `dudrim.get(이름, 기본)`: 설정 값이나 저장한 값 읽기. `dudrim.set(이름, 값)`: 값 저장 (두드림을 껐다 켜도 남음, 작은 값만).
- `dudrim.css("CSS 글")`: 화면 모양 바꾸기 (예: 글자 색·단추 모양). 화면 요소의 id 는 '깊은 개조용 게임 소스' 의 `index.html` 에서 볼 수 있어요.
- `dudrim.button({ label, where, onClick, title })`: 단추 만들기. `where`: `"home"`(위쪽 단추 줄) `"song"`(노래 정보 단추 줄) `"pause"`(멈춤 창).
- `dudrim.toast("글", ms)`: 아래쪽에 잠깐 알림. `dudrim.log(…)`: 개발자 도구(F12) 콘솔에 쓰기.
- `dudrim.game.version` (두드림 버전), `dudrim.game.edition` (`"site"` 사이트 · `"friend"` 친구 PC 프로그램 · `"pc"` 내 PC 판), `dudrim.id`, `dudrim.name`.

### 속 값 (바뀔 수 있음 — 꼭 필요할 때만)
쉬운 모드로 안 되면 게임 속 값을 직접 만질 수 있어요. 업데이트 때 이름이 바뀔 수 있어요.
- `dudrim.app` = 화면 상태: `app.screen`, `app.settings`(설정 값), `app.songs`, `app.sel`(고른 노래 번호), `app.diff`, `app.game`, `app.startPlay(auto)`, `app.openSettings()`, `app.toast(글)`.
- `game` (start·frame 이 받는 것): `game.lanes`, `game.notes` (노트마다 `{ t, lane, end, hit, tail }`, `hit` 은 판정 이름이나 null), `game.combo`, `game.maxCombo`, `game.counts`, `game.score()`, `game.acc()`, `game.speed`(노트 빠르기 설정 값, 읽기용), `game.running`·`game.paused`, `game.colors`(줄 색 배열 — 바꿀 때는 `game.colors = [...]` 처럼 **새 배열**로 바꾸고 `game.sprites = new Map()` 로 노트 그림을 새로), `game.pause()`.
- 노트 효과 (노래마다 '노트 다시 만들기' 의 효과: `"none"` 없음 · `"rush"` 빨라지기 · `"stop"` 멈칫 · `"pulse"` 출렁 · `"mix"` 섞어서): `game.fxKind` 에 들어 있어요. 노트는 시간 대신 **'내려오는 자리'** 로 그려요: `game.scrollAt(초)` = 그 노래 시간의 자리(초 단위, 효과가 없으면 시간 그대로). 노트마다 `n.sp`(머리 자리)·`n.spe`(긴 노트 끝 자리)가 미리 셈해져 있어요. 판정은 늘 시간(`n.t`)으로 해요.
- 내 효과 만들기: `start` 이벤트에서 `game.setScroll((t) => 자리)` 로 바꿀 수 있어요 (늘 같거나 커지는 함수 — 작아지면 노트가 거꾸로 가요). 예: `dudrim.on("start", (g) => g.setScroll((t) => t + 0.15 * Math.sin(t * 3)))`. `game.setScroll(null)` 은 효과 없음.
- `dudrim.Dudrim` = 게임 엔진 모음 (`Dudrim.J` 판정 표, `Dudrim.PALETTE` 줄 색 …).

---

## 깊은 개조: `dudrim.patch(파일, 찾을 글, 바꿀 글, { all })`

게임 소스 파일의 **글을 찾아서 바꾼 뒤** 게임을 켜요. 게임 규칙·화면·점수 계산까지 무엇이든 바꿀 수 있어요.

```js
// 완벽 판정 폭을 ±40ms 에서 ±60ms 로 (연습용)
dudrim.patch("game.js",
  '{ key: "perfect", name: "완벽", win: 0.040,',
  '{ key: "perfect", name: "완벽", win: 0.060,');
```

- 바꿀 수 있는 파일: `index.html` `style.css` `game.js` `app.js` `mods-ui.js` `engine.js` `backend-web.js` `backend-server.js` `link-local.js` `battle.js` `battle-net.js` `notecode.js` `notedraw.js`. 그 판에서 쓰지 않는 파일의 개조는 그냥 넘어가요 (예: 내 PC 판은 판을 파이썬으로 만들어서 `engine.js` 개조는 넘어감 — 노트 코드를 확인할 때와 대결 방장이 악기 판을 만들 때만 고치지 않은 `engine.js` 를 불러 씀).
- **찾을 글은 소스에 한 곳만** 있어야 해요. 여러 곳에 있으면 앞뒤 글을 더 넣어 한 곳만 찾게 하거나, 모두 바꾸려면 `{ all: true }`.
- 찾을 글은 줄바꿈·띄어쓰기까지 **소스와 똑같이** 써요 (여러 줄이면 자바스크립트 문자열에 `\n`). 정규식(`/…/`)도 돼요 — 정규식이면 바꿀 글에 `$1` 을 쓸 수 있어요. 문자열로 찾을 때는 바꿀 글이 그대로 들어가요.
- 바꿀 글 자리에 함수를 줘도 돼요: `(찾은글) => 새글`.
- 한 모드의 개조 중 **하나라도 못 찾으면 그 모드 전체가 꺼지고** "맞지 않아 꺼짐" 과 이유가 나와요 (다른 모드는 그대로). 두드림이 업데이트되면 소스가 바뀌어서 이렇게 될 수 있어요 → 새 소스를 다시 받아서 AI 에게 고쳐 달라고 하면 돼요.
- `index.html` 개조는 `<body>` 안만 적용돼요. `style.css` 를 조금 바꿀 때는 `dudrim.css` 가 더 쉬워요.
- `engine.js`(노트 판 만들기·소리 분석)를 바꾸면 사이트판·친구 프로그램에서 **새로 넣는 노래**와 노트 다시 만들기에 적용돼요.
- 모드 칸의 **편집 → 확인하기** 를 누르면 개조마다 지금 판에 맞는지 보여 줘요.

### 깊은 개조 요령
- 소스는 모드 칸 **깊은 개조용 게임 소스 받기** 에서 파일마다 또는 한 파일로 받을 수 있어요.
- 파일 지도: `game.js` = 게임(시계·노트 그리기·판정·점수·치는 소리·타격 효과·노트 효과(makeScroll)·노트 모양(직접 그린 모양 포함)), `app.js` = 화면(노래 목록·설정·결과·노트 사진·노트 다시 만들기), `notedraw.js` = 노트 모양 그리기 창(그림 → 테두리 모양 → 설정 `noteDraw`), `index.html` = 화면 뼈대, `style.css` = 모양, `engine.js` = 브라우저 안 소리 분석과 판 만들기, `backend-*.js` = 저장, `battle.js` = 대결(방·방식(개인전·팀전·파티)·노래와 악기 판 보내기·친구 노트 창·아이템·파티 순위표·결과), `battle-net.js` = 대결 연결(초대 코드·만남 장소·컴퓨터끼리 연결 — 바꾸면 다른 버전과 같은 방에 못 들어갈 수 있음), `notecode.js` = 노트 코드(노래마다 12글자 코드로 친구와 같은 노트 — 판 만드는 방식을 바꾸는 모드를 켜면 친구 코드와 노트가 달라져요), `mods.js` = 모드 불러오기(바꿀 수 없음), `mods-ui.js` = 모드 칸 화면.
- 함수 하나를 통째로 바꾸고 싶으면 그 함수의 첫 줄(이름이 있는 줄)을 찾아서, 바꿀 글에 새 함수 + 옛 함수 이름을 바꾼 것을 넣는 식으로 해요.
- 깊은 개조와 쉬운 모드를 한 모드에 같이 써도 돼요.

---

## 예시

### 1) 노트 거울 (판 고치기)
```js
// ==두드림 모드==
// @이름 노트 거울
// @버전 1.0
// @만든이 두드림
// @설명 노트 줄을 좌우로 뒤집어요 (D↔K, F↔J)
// ==/두드림 모드==
dudrim.on("chart", (chart, info) => {
  for (const key in chart.charts) {
    for (const n of chart.charts[key].notes) n[1] = info.lanes - 1 - n[1];
  }
});
```

### 2) 콤보 크게 보기 (화면에 그리기 + 설정)
```js
// ==두드림 모드==
// @이름 콤보 크게 보기
// @버전 1.0
// @만든이 두드림
// @설명 노트 창 옆에 지금 콤보를 크게 보여 줘요
// ==/두드림 모드==
dudrim.setting("color", { type: "color", label: "글자 색", default: "#ffd166" });
dudrim.setting("size", { type: "range", label: "글자 크기", default: 64, min: 32, max: 120, step: 4 });
dudrim.on("frame", (ctx, game, info) => {
  if (info.combo < 2) return;
  const f = info.field, size = dudrim.get("size");
  ctx.font = "800 " + size + 'px "Malgun Gothic", sans-serif';
  ctx.fillStyle = dudrim.get("color");
  ctx.globalAlpha = 0.8;
  ctx.textAlign = "right";
  ctx.fillText(String(info.combo), f.x - 30, info.h * 0.5);
  ctx.font = '700 18px "Malgun Gothic", sans-serif';
  ctx.fillText("콤보", f.x - 30, info.h * 0.5 + 30);
});
```

### 3) 넓은 판정 (깊은 개조)
```js
// ==두드림 모드==
// @이름 넓은 판정 (연습용)
// @버전 1.0
// @만든이 두드림
// @설명 판정 폭을 넓혀요: 완벽 ±60ms, 좋음 ±110ms, 아쉬움 ±150ms
// ==/두드림 모드==
dudrim.patch("game.js", '{ key: "perfect", name: "완벽", win: 0.040,', '{ key: "perfect", name: "완벽", win: 0.060,');
dudrim.patch("game.js", '{ key: "good", name: "좋음", win: 0.080,', '{ key: "good", name: "좋음", win: 0.110,');
dudrim.patch("game.js", '{ key: "ok", name: "아쉬움", win: 0.120,', '{ key: "ok", name: "아쉬움", win: 0.150,');
// 판정 표와 따로, '이보다 멀면 헛누름·놓침' 으로 보는 폭(WIN_OK)도 같이 넓혀야 해요 — 소스를 보고 찾은 것
dudrim.patch("game.js", "const WIN_OK = 0.120;", "const WIN_OK = 0.150;");
```
- 이 예시처럼 값 하나가 여러 곳에 쓰일 수 있어요. 깊은 개조 전에 소스에서 그 값을 쓰는 곳을 모두 찾아보세요.

### 4) 키로 멈추기 (키 가로채기)
```js
// ==두드림 모드==
// @이름 P 로 멈추기
// @버전 1.0
// @만든이 두드림
// @설명 게임 중에 P 키를 누르면 멈춰요
// ==/두드림 모드==
dudrim.on("key", (e, screen) => {
  if (screen === "game" && e.code === "KeyP" && !e.repeat) {
    const g = dudrim.app.game;
    if (g && g.running) g.pause();
    return true;
  }
});
```

---

## 모드 칸 쓰는 법 (사용자)
- 위쪽 **모드** 단추 → **내 모드** 에서 켜고 끄기(스위치), 설정, **편집**, **파일로 저장**(친구에게 주기), **지우기**.
- **새 모드 만들기**: 빈 모드 틀이 나와요. AI 가 준 코드를 통째로 붙여 넣고 **저장하고 다시 켜기**.
- **파일로 넣기**: 친구가 준 모드 파일(.js)을 넣어요 (창에 끌어다 놓아도 돼요). 처음 켤 때 한 번 물어봐요.
- **창작마당**: 두드림을 만든 사람이 확인한 모드를 받아요. 받으면 바로 켜지고, 새 버전이 나오면 '업데이트' 단추가 나와요.
- 켜다가 멈추면 다음에 켤 때 **모드 끄고 켜기** 를 물어봐요. 모드 때문에 화면이 안 나오면 그걸 누르세요.
- 내 PC 판은 모드가 자료 폴더의 **모드** 폴더에 파일로 있어요 (**모드 폴더 열기**). 그 폴더에 .js 파일을 넣어도 모드가 돼요.
- 모드를 켜도 점수 기록은 그대로 남아요 (깊은 개조로 판정을 바꾸면 점수가 쉬워질 수 있어요).
