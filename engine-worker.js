/* 두드림 분석 일꾼: 화면이 멈추지 않게 따로 돌림 (사이트판) */
importScripts("engine.js");
self.onmessage = (e) => {
  const { id, pcm, dur, lanes, seed } = e.data;
  try {
    const A = self.DudrimEngine.analyze(pcm, dur, (f, m) => self.postMessage({ id, type: "progress", f, m }));
    const chart = self.DudrimEngine.makeCharts(A, lanes, seed);
    self.postMessage({ id, type: "done", A, chart });
  } catch (err) {
    self.postMessage({ id, type: "error", error: String((err && err.stack) || err) });
  }
};
