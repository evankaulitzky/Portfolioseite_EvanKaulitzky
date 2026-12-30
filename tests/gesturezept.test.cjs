// node --test tests/gesturezept.test.cjs
// Testet den Kameraablauf mit MediaPipe-Messpunkten ohne Kamera oder externe Pakete.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,
  '../Projektgalerie_Kaulitzky/Projektgalerie/apps/rezept-gesten/js/camgesture.js'), 'utf8');

function camera() {
  const app = {
    URL, document: { currentScript: {src: 'http://localhost/js/camgesture.js'}, getElementById: () => null }
  };
  vm.runInNewContext(source, app);
  const events = [];
  app.Cam.onGesture = gesture => events.push(gesture);
  app.Cam.octx = {clearRect() {}, beginPath() {}, arc() {}, fill() {}};
  const video = { videoWidth: 480, videoHeight: 640, currentTime: 0 };
  let result, now = 0;
  app.Cam.handTracking = {
    recognizer: { recognizeForVideo: () => result },
    trail: [], blocked: false, lastFrame: -Infinity, videoTime: -1,
    since: null, missingSince: null, latched: false
  };
  function frame(side, x, y = 0.5, dt = 100, hand = 'Right') {
    const points = Array.from({length: 21}, () => ({x, y}));
    const offset = (side === 'palm') === (hand === 'Right') ? 0.07 : -0.07;
    points[0].y += 0.12;
    points[5].x += offset;
    points[17].x -= offset;
    result = {
      landmarks: side ? [points] : [],
      handedness: [[{ categoryName: hand, score: side === 'unknown' ? 0.52 : 0.95 }]],
      gestures: side === 'V' ? [[{ categoryName: 'Victory', score: 0.99 }]] : []
    };
    now += dt;
    video.currentTime = now / 1000;
    app.camHandStep(video, now);
  }
  return { events, frame };
}

test('Beide Handseiten funktionieren mit beiden Händen und in beiden Wischrichtungen', () => {
  for (const hand of ['Left', 'Right']) for (const side of ['palm', 'back']) {
    for (const dir of [-1, 1]) {
      const {frame, events} = camera();
      for (let n = -2; n <= 2; ++n) frame(side, .5 + dir * n * .07, .5, 100, hand);
      assert.deepEqual(events, [side === 'palm' ? 'weiter' : 'zurueck']);
    }
  }
});

test('Kurzer diagonaler Wisch mit einem fehlenden Bild und direkter Gegenaktion', () => {
  const {frame, events} = camera();
  frame('palm', .35, .35);
  frame(null);
  frame('palm', .5, .5);
  frame('back', .5);
  frame('back', .5, .5, 100);
  frame('back', .5, .7, 180);
  assert.deepEqual(events, ['weiter', 'zurueck']);
});

test('Zurückführen und Stillhalten lösen nichts aus. Nach einer Pause erneut wischen', () => {
  const {frame, events} = camera();
  for (const x of [.3,.4,.5,.6,.7,.6,.5,.4,.3,.3,.3,.3,.3,.3]) frame('palm', x);
  assert.deepEqual(events, ['weiter']);
  frame('palm', .4);
  frame('palm', .53);
  assert.deepEqual(events, ['weiter', 'weiter']);
});

test('Kein Blättern bei Zittern, Drehen, unklarer Handseite, Verlassen des Felds oder langer Bildlücke', () => {
  const {frame, events} = camera();
  for (let i = 0; i < 12; ++i) frame('palm', .5 + Math.sin(i) * .02);
  frame('back', .5);
  frame('back', .9);
  frame('back', .26);
  frame('back', .65, .5, 700);
  frame('unknown', .35);
  frame('palm', .4);
  for (let i = 1; i <= 12; ++i) frame('palm', .4 + i * .02);
  assert.deepEqual(events, []);
});

test('Das gehaltene V-Zeichen bedient nur einmal den Timer', () => {
  const {frame, events} = camera();
  frame('palm', .3);
  for (let i = 0; i < 18; ++i) frame('V', i % 2 ? .4 : .6);
  frame('palm', .6);
  assert.deepEqual(events, ['tippen']);
});
