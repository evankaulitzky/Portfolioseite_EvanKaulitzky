// Kamera-Gesten und Zwei-Finger-Haltegeste für Webcam und Smartphone.
// Die Wischgesten verwenden Bildbewegung, die Haltegeste verwendet ein lokales MediaPipe-Modell.
//
// Prinzip: Das Kamerabild wird auf 80×60 Pixel verkleinert und mit dem vorherigen Bild verglichen.
// Wo sich etwas bewegt (die Hand), entsteht ein "Bewegungsfleck". Wandert dessen Schwerpunkt
// innerhalb kurzer Zeit weit genug nach links/rechts/oben/unten, gilt das als Wischgeste.
// Das Bild wird gespiegelt ausgewertet, damit "Hand nach rechts" auch rechts im Vorschaubild ist.
var Cam = {
  W: 80, H: 60,
  stream: null, video: null, work: null, wctx: null, overlay: null, octx: null,
  prev: null, hist: [], lastFire: 0, timer: null, request: null,
  sens: 0.5,          // 0 = unempfindlich, 1 = sehr empfindlich (Regler im Panel)
  facing: 'user',     // 'user' = Frontkamera, 'environment' = Rückkamera (Handy)
  onGesture: null, handTracking: null
};
var camModelUrl = new URL('../vendor/mediapipe/', document.currentScript.src);
var camModelPromise = null;
var TIMER_POSE_HOLD = 1000;
var TIMER_POSE_RELEASE = 350;
var TIMER_POSE_FRAME_INTERVAL = 100;

function camSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

function camRunning() { return !!(Cam.stream || Cam.request); }

function startCam(onStatus, onGesture) {
  if (camRunning()) return;
  Cam.onGesture = onGesture;
  if (!camSupported()) {
    onStatus(window.isSecureContext === false
      ? 'Kamera nur über eine sichere Adresse möglich (https:// oder localhost). Über „Projektgalerie starten.cmd“ öffnen.'
      : 'Dieser Browser unterstützt keinen Kamerazugriff.', false);
    return;
  }
  var request = {};
  Cam.request = request;
  onStatus('Erlaube den Kamerazugriff im Browser.', true);
  navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: Cam.facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }
  }).then(function (stream) {
    if (Cam.request !== request) {
      stream.getTracks().forEach(function (track) { track.stop(); });
      return;
    }
    Cam.stream = stream;
    buildCamPreview();
    Cam.video.srcObject = stream;
    var p = Cam.video.play(); if (p && p.catch) p.catch(function () {});
    Cam.prev = null; Cam.hist = []; Cam.lastFire = -Infinity;
    Cam.timer = setInterval(camStep, 50);   // ca. 20 Auswertungen pro Sekunde
    Cam.request = null;
    onStatus('Wischgesten aktiv. Timer-Geste wird geladen …', true);
    loadTimerGesture(stream, onStatus);
  }).catch(function (err) {
    if (Cam.request !== request) return;
    stopCam();
    var name = err && err.name;
    var msg = {
      NotAllowedError: 'Kamerazugriff wurde verweigert (Browser-Einstellungen oder eingebettetes Fenster).',
      SecurityError: 'Kamerazugriff ist hier nicht erlaubt (nur über https:// oder localhost).',
      NotFoundError: 'Keine Kamera gefunden.',
      NotReadableError: 'Die Kamera wird gerade von einem anderen Programm benutzt.',
      OverconstrainedError: 'Die Kamera unterstützt die Einstellungen nicht.'
    }[name] || ('Kamera konnte nicht gestartet werden (' + (name || err) + ').');
    onStatus(msg, false);
  });
}

function stopCam(onStatus) {
  Cam.request = null;
  if (Cam.timer) clearInterval(Cam.timer);
  Cam.timer = null;
  if (Cam.stream) Cam.stream.getTracks().forEach(function (t) { t.stop(); });
  if (Cam.video) Cam.video.srcObject = null;
  Cam.stream = null;
  Cam.handTracking = null;
  var box = document.getElementById('hf-cam');
  if (box) box.hidden = true;
  renderTimerPose(null, 0);
  if (onStatus) onStatus('Kamera aus.', false);
}

function loadTimerGesture(stream, onStatus) {
  if (!camModelPromise) {
    camModelPromise = import(new URL('vision_bundle.mjs', camModelUrl).href).then(async function (vision) {
      var files = await vision.FilesetResolver.forVisionTasks(new URL('wasm', camModelUrl).href);
      return vision.GestureRecognizer.createFromOptions(files, {
        baseOptions: { modelAssetPath: new URL('gesture_recognizer.task', camModelUrl).href, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 1,
        cannedGesturesClassifierOptions: { categoryAllowlist: ['Victory'], scoreThreshold: 0.55 }
      });
    }).catch(function (error) {
      camModelPromise = null;
      throw error;
    });
  }
  camModelPromise.then(function (recognizer) {
    if (Cam.stream !== stream) return;
    Cam.handTracking = {
      recognizer: recognizer, lastFrame: -Infinity, videoTime: -1,
      since: null, missingSince: null, latched: false,
      onError: function () { onStatus('Wischen aktiv. Timer-Geste konnte nicht geladen werden.', true); }
    };
    onStatus('Kamera aktiv. Halte Zeige- und Mittelfinger als V eine Sekunde ruhig ins Bild. Senke die Hand kurz vor der nächsten Timer-Aktion.', true);
  }).catch(function () {
    if (Cam.stream === stream) onStatus('Wischen aktiv. Timer-Geste konnte nicht geladen werden.', true);
  });
}

function updateTimerPose(state, isVictory, now, onTimer) {
  if (!isVictory) {
    if (state.since === null) return false;
    if (state.missingSince === null) state.missingSince = now;
    if (now - state.missingSince < TIMER_POSE_RELEASE) return true;
    state.since = null;
    state.missingSince = null;
    state.latched = false;
    return false;
  }
  // A brief tracking dropout pauses the hold. A longer release arms the next action.
  if (state.since === null || (state.missingSince !== null && now - state.missingSince >= TIMER_POSE_RELEASE)) {
    state.since = now;
    state.latched = false;
  } else if (state.missingSince !== null && !state.latched) {
    state.since += now - state.missingSince;
  }
  state.missingSince = null;
  if (!state.latched && now - state.since >= TIMER_POSE_HOLD) {
    state.latched = true;
    onTimer();
  }
  return true;
}

function renderTimerPose(state, now) {
  var label = document.getElementById('hf-cam-pose');
  if (!label) return;
  label.hidden = !state || state.since === null;
  if (label.hidden) return;
  var progress = state.latched ? 1 : Math.min(1, ((state.missingSince ?? now) - state.since) / TIMER_POSE_HOLD);
  label.style.setProperty('--hold-progress', (progress * 100) + '%');
  label.textContent = state.latched ? 'Hand kurz senken' : 'V-Zeichen halten';
}

function hasVictoryLandmarks(points) {
  if (!points || points.length !== 21) return false;

  function distance(a, b) {
    return Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y, points[a].z - points[b].z);
  }

  var palm = distance(0, 9);
  if (!(palm > 0)) return false;

  function fingerReach(base) {
    var length = distance(base, base + 1) + distance(base + 1, base + 2) + distance(base + 2, base + 3);
    return length > 0 ? distance(base, base + 3) / length : 1;
  }

  function extended(base) {
    return fingerReach(base) >= 0.85 && distance(0, base + 3) - distance(0, base + 1) > palm * 0.15;
  }

  function folded(base) {
    return fingerReach(base) <= 0.80 || distance(0, base + 3) - distance(0, base + 1) <= palm * 0.10;
  }

  // Relative 3D distances keep the test independent of hand size and rotation.
  var spread = Math.max(palm * 0.25, distance(5, 9) * 1.2);
  return distance(8, 12) >= spread && extended(5) && extended(9) && folded(13) && folded(17);
}

function camTimerStep(video, now) {
  var hand = Cam.handTracking;
  if (!hand) return false;
  var frameGap = now - hand.lastFrame;
  if (frameGap < TIMER_POSE_FRAME_INTERVAL || video.currentTime === hand.videoTime) return hand.since !== null;
  if (frameGap >= TIMER_POSE_RELEASE) {
    // A stalled camera or background tab cannot finish a hold or prove a release.
    if (!hand.latched) hand.since = null;
    hand.missingSince = null;
  }
  hand.lastFrame = now;
  hand.videoTime = video.currentTime;
  try {
    var result = hand.recognizer.recognizeForVideo(video, now);
    var categories = result.gestures[0] || [];
    var threshold = hand.since === null ? 0.65 : 0.55;
    var isVictory = categories.some(function (gesture) { return gesture.categoryName === 'Victory' && gesture.score >= threshold; }) ||
      hasVictoryLandmarks(result.worldLandmarks[0]);
    var hasPose = updateTimerPose(hand, isVictory, now, function () {
      flashCamPreview();
      if (Cam.onGesture) Cam.onGesture('tippen');
    });
    renderTimerPose(hand, now);
    return hasPose;
  } catch (error) {
    Cam.handTracking = null;
    renderTimerPose(null, 0);
    hand.onError();
    return false;
  }
}

function flashCamPreview() {
  var box = document.getElementById('hf-cam');
  if (box) { box.classList.remove('fire'); void box.offsetWidth; box.classList.add('fire'); }
}

function buildCamPreview() {
  var box = document.getElementById('hf-cam');
  if (!box) {
    box = document.createElement('div');
    box.id = 'hf-cam';
    box.className = 'hf-cam';
    box.innerHTML = '<video playsinline muted></video><canvas width="80" height="60"></canvas>' +
      '<span class="hf-cam-label">Kamera-Gesten</span>';
    document.body.appendChild(box);
    Cam.video = box.querySelector('video');
    Cam.overlay = box.querySelector('canvas');
    Cam.octx = Cam.overlay.getContext('2d');
    Cam.work = document.createElement('canvas');
    Cam.work.width = Cam.W; Cam.work.height = Cam.H;
    Cam.wctx = Cam.work.getContext('2d', { willReadFrequently: true });
  }
  if (!document.getElementById('hf-cam-pose')) {
    var label = document.createElement('span');
    label.id = 'hf-cam-pose';
    label.className = 'hf-cam-pose';
    label.hidden = true;
    box.appendChild(label);
  }
  box.hidden = false;
}

function camStep() {
  var v = Cam.video;
  if (!v || v.readyState < 2) return;
  var W = Cam.W, H = Cam.H, ctx = Cam.wctx;
  var now = performance.now();
  var o = Cam.octx;
  o.clearRect(0, 0, W, H);
  if (camTimerStep(v, now)) {
    Cam.prev = null;
    Cam.hist = [];
    return;
  }
  ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1);   // spiegeln: beide Kameras schauen auf die Person, "Hand nach rechts" = rechts im Bild
  ctx.drawImage(v, 0, 0, W, H);
  ctx.restore();
  var px = ctx.getImageData(0, 0, W, H).data;
  var gray = new Uint8Array(W * H);
  for (var i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;

  if (Cam.prev) {
    var thr = 38 - Cam.sens * 20;                        // Helligkeitsänderung, ab der ein Pixel "bewegt" ist
    var cnt = 0, sx = 0, sy = 0;
    o.fillStyle = 'rgba(255,40,140,0.75)';
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var k = y * W + x;
        if (Math.abs(gray[k] - Cam.prev[k]) > thr) { cnt++; sx += x; sy += y; o.fillRect(x, y, 1, 1); }
      }
    }
    var frac = cnt / (W * H);
    // Nur echte Handbewegung: nicht zu wenig (Rauschen), nicht zu viel (Licht/Kamera wackelt)
    if (frac > 0.012 && frac < 0.55) Cam.hist.push({ t: now, x: sx / cnt / W, y: sy / cnt / H });
  }
  Cam.prev = gray;

  // Verlauf der letzten 650 ms
  while (Cam.hist.length && now - Cam.hist[0].t > 650) Cam.hist.shift();
  var h = Cam.hist;
  if (h.length > 1) {
    o.strokeStyle = '#ffd400'; o.lineWidth = 2; o.beginPath();
    o.moveTo(h[0].x * W, h[0].y * H);
    for (var n = 1; n < h.length; n++) o.lineTo(h[n].x * W, h[n].y * H);
    o.stroke();
  }
  if (now - Cam.lastFire < 900 || h.length < 4) return;

  // Bewegungsrichtung: Mittel der ersten und letzten Punkte (robuster als Einzelpunkte)
  var a = avg(h.slice(0, 2)), b = avg(h.slice(-2));
  var dx = b.x - a.x, dy = b.y - a.y;
  var need = 0.36 - Cam.sens * 0.16;                   // nötiger Weg (Anteil der Bildbreite)
  var dir = null;
  if (Math.abs(dx) > need && Math.abs(dx) > 1.5 * Math.abs(dy)) dir = dx > 0 ? 'rechts' : 'links';
  else if (Math.abs(dy) > need * 0.8 && Math.abs(dy) > 1.5 * Math.abs(dx)) dir = dy > 0 ? 'runter' : 'hoch';
  if (dir) {
    Cam.lastFire = now; Cam.hist = [];
    flashCamPreview();
    if (Cam.onGesture) Cam.onGesture(dir);
  }
}

function avg(pts) {
  var x = 0, y = 0;
  for (var i = 0; i < pts.length; i++) { x += pts[i].x; y += pts[i].y; }
  return { x: x / pts.length, y: y / pts.length };
}
