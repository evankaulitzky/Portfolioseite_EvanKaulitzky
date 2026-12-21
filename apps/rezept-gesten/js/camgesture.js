// Kamera-Gesten und Zwei-Finger-Haltegeste für Webcam und Smartphone.
// Die Wischgesten verwenden Bildbewegung, die Haltegeste verwendet ein lokales MediaPipe-Modell.
//
// Prinzip: Das Kamerabild wird auf 80×60 Pixel verkleinert und mit dem vorherigen Bild verglichen.
// Wo sich etwas bewegt (die Hand), entsteht ein "Bewegungsfleck". Wandert dessen Schwerpunkt
// innerhalb kurzer Zeit weit genug nach links/rechts/oben/unten, gilt das als Wischgeste.
// Das Bild wird gespiegelt ausgewertet, damit "Hand nach rechts" auch rechts im Vorschaubild ist.
// Gesten zählen nur im grün markierten Feld der Vorschau (GESTURE_ZONE); Bewegung außerhalb wird
// ignoriert. Ob es vor oder zurück geht, entscheidet die Handseite (MediaPipe-Handerkennung):
// Handfläche zur Kamera = weiter, Handrücken zur Kamera = zurück – die Wischrichtung ist egal.
// Solange das Handmodell noch lädt, entscheidet die Richtung (links/hoch weiter, rechts/runter zurück). Nur zügige Bewegungen zählen; die Rückbewegung der Hand nach einer Geste (z. B. Hand nach dem
// Hochwischen wieder senken) wird ignoriert, bis die Hand kurz ruhig war oder das Bild verlassen hat.
var Cam = {
  W: 80, H: 60,
  stream: null, video: null, work: null, wctx: null, overlay: null, octx: null,
  prev: null, prevMean: 0, hist: [], lastFire: 0, timer: null, request: null,
  last: null,         // letzte ausgelöste Geste { dir, t, quietSince, settled } für die Rückbewegungs-Sperre
  sides: [],          // erkannte Handseiten { t, palm, weight } der letzten Sekunden
  pending: null,      // Wischbewegung, deren Handseite noch erkannt werden muss
  motionStart: 0, lastMotionT: -Infinity,   // Beginn und letzter Zeitpunkt der aktuellen Bewegung
  onNotice: null,     // Hinweis an die Oberfläche (z. B. Handseite nicht erkannt)
  sens: 0.5,          // 0 = unempfindlich, 1 = sehr empfindlich (Regler im Panel)
  facing: 'user',     // 'user' = Frontkamera, 'environment' = Rückkamera (Handy)
  onGesture: null, handTracking: null
};
var camModelUrl = new URL('../vendor/mediapipe/', document.currentScript.src);
var camModelPromise = null;
var TIMER_POSE_HOLD = 1000;
var TIMER_POSE_RELEASE = 350;
var TIMER_POSE_FRAME_INTERVAL = 100;
var SWIPE_WINDOW = 650;        // ms Bewegungsverlauf
var SWIPE_LOCK = 800;          // ms nach einer Geste keine weitere
var RETURN_MIN = 2000;         // ms: Gegenrichtung mindestens so lange gesperrt …
var RETURN_QUIET = 700;        // … und bis die Hand einmal so lange ruhig war (oder das Feld verlassen hat)
var RETURN_MAX = 4500;         // spätestens dann wieder frei
var OPPOSITE = { hoch: 'runter', runter: 'hoch', links: 'rechts', rechts: 'links' };
var SIDE_BEFORE = 500;         // ms vor Beginn der Wischbewegung zählt die Handseite schon mit
var SIDE_WAIT = 450;           // ms Wartezeit auf die Handseite, falls die Hand beim Wischen verwischt war
var SIDE_SHOW = 600;           // ms Anzeige der zuletzt erkannten Handseite in der Vorschau
var MOTION_PAUSE_MAX = 400;    // ms: so lange darf das Handmodell während einer Wischbewegung pausieren
// Gestenfeld als Anteil des (gespiegelten) Kamerabilds; in der Vorschau grün markiert
var GESTURE_ZONE = { x0: 0.2, x1: 0.8, y0: 0.15, y1: 0.85 };

function inGestureZone(x, y) {
  return x >= GESTURE_ZONE.x0 && x <= GESTURE_ZONE.x1 && y >= GESTURE_ZONE.y0 && y <= GESTURE_ZONE.y1;
}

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
    Cam.prev = null; Cam.hist = []; Cam.lastFire = -Infinity; Cam.last = null; Cam.sides = []; Cam.pending = null; Cam.lastMotionT = -Infinity;
    Cam.timer = setInterval(camStep, 50);   // ca. 20 Auswertungen pro Sekunde
    Cam.request = null;
    onStatus('Wischen aktiv, vorerst entscheidet die Richtung. Handerkennung wird geladen …', true);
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
  Cam.pending = null;
  Cam.sides = [];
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
        // Kein Filter auf "Victory": sonst liefert das Modell nur Hände mit V-Zeichen und die
        // Handseite (Fläche/Rücken) ließe sich beim Wischen nicht erkennen. Das V wird unten geprüft.
        cannedGesturesClassifierOptions: { scoreThreshold: 0, maxResults: 3 }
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
      onError: function () { onStatus('Wischen aktiv, die Richtung entscheidet. Handerkennung konnte nicht geladen werden.', true); }
    };
    onStatus('Kamera aktiv. Im grünen Feld wischen: Handfläche = weiter, Handrücken = zurück. Timer: Zeige- und Mittelfinger als V eine Sekunde ruhig halten, vor der nächsten Timer-Aktion die Hand kurz senken.', true);
  }).catch(function () {
    if (Cam.stream === stream) onStatus('Wischen aktiv, die Richtung entscheidet. Handerkennung konnte nicht geladen werden.', true);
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

// Handmitte (Handgelenk und Fingeransätze) im gespiegelten Bild muss im Gestenfeld liegen
function handInZone(points) {
  if (!points || points.length !== 21) return false;
  var x = 0, y = 0, ids = [0, 5, 9, 13, 17];
  for (var i = 0; i < ids.length; i++) { x += points[ids[i]].x; y += points[ids[i]].y; }
  return inGestureZone(1 - x / ids.length, y / ids.length);
}

// Handfläche oder Handrücken? MediaPipe erkennt am Aussehen, ob es die linke oder rechte Hand ist.
// Zusammen mit dem Drehsinn Handgelenk → Zeigefinger- → Kleinfingeransatz im ungespiegelten
// Kamerabild ergibt das die sichtbare Seite (geprüft an Fotos von Handflächen und Handrücken
// beider Hände, auch gespiegelt). Die Drehung der Hand in der Bildebene spielt keine Rolle.
function handSide(result, aspect) {
  var pts = result.landmarks && result.landmarks[0];
  var list = result.handedness || result.handednesses || [];
  var cat = list[0] && list[0][0];
  if (!pts || pts.length !== 21 || !cat || !handInZone(pts)) return null;
  var w = pts[0], a = pts[5], b = pts[17];
  var ax = (a.x - w.x) * aspect, ay = a.y - w.y, bx = (b.x - w.x) * aspect, by = b.y - w.y;
  var len = Math.hypot(ax, ay) * Math.hypot(bx, by);
  if (!(len > 0)) return null;
  var turn = (ax * by - ay * bx) / len;
  if (Math.abs(turn) < 0.15 || cat.score < 0.6) return null;   // Hand von der Seite gesehen: unklar
  return { palm: (cat.categoryName === 'Right') === (turn < 0), weight: cat.score * Math.min(1, Math.abs(turn) / 0.4) };
}

// Überwiegende Handseite seit "from" ('palm', 'back' oder null)
function recentSide(from) {
  var score = 0;
  for (var i = 0; i < Cam.sides.length; i++) {
    var s = Cam.sides[i];
    if (s.t >= from) score += s.palm ? s.weight : -s.weight;
  }
  if (Math.abs(score) < 0.3) return null;
  return score > 0 ? 'palm' : 'back';
}

function renderHandSide(now) {
  var badge = document.getElementById('hf-cam-side');
  if (!badge) return;
  var last = Cam.sides[Cam.sides.length - 1];
  var text = last && now - last.t < SIDE_SHOW ? (last.palm ? 'Handfläche ›' : '‹ Handrücken') : '';
  if (badge.textContent !== text) badge.textContent = text;
  badge.hidden = !text;
  badge.classList.toggle('back', !!last && !last.palm);
}

function fireCamGesture(name) {
  flashCamPreview();
  if (Cam.onGesture) Cam.onGesture(name);
}

// Wischbewegung mit der erkannten Handseite auslösen; ohne Handmodell entscheidet die Richtung
function resolvePending(now) {
  var p = Cam.pending;
  if (!p) return;
  var side = recentSide(p.from);
  if (side) {
    Cam.pending = null;
    if (Cam.last) Cam.last.side = side;
    fireCamGesture(side === 'palm' ? 'weiter' : 'zurueck');
    return;
  }
  if (!Cam.handTracking) { Cam.pending = null; fireCamGesture(p.dir); return; }
  if (now - p.t >= SIDE_WAIT) {
    Cam.pending = null;
    if (Cam.onNotice) Cam.onNotice('Handseite nicht erkannt – Hand beim Wischen deutlich ins grüne Feld halten.');
  }
}

function camTimerStep(video, now) {
  var hand = Cam.handTracking;
  if (!hand) return false;
  var frameGap = now - hand.lastFrame;
  if (frameGap < TIMER_POSE_FRAME_INTERVAL || video.currentTime === hand.videoTime) return hand.since !== null;
  // Das Handmodell braucht viel Rechenzeit. Sobald die Handseite einer Bewegung bekannt ist,
  // pausiert es kurz, damit die Bewegungserkennung dicht genug abtastet.
  var newest = Cam.sides[Cam.sides.length - 1];
  var sideKnown = !!newest && newest.t >= Cam.motionStart - SIDE_BEFORE;
  if (hand.since === null && !Cam.pending && sideKnown && now - Cam.lastMotionT < 120 && frameGap < MOTION_PAUSE_MAX) return false;
  if (frameGap >= TIMER_POSE_RELEASE) {
    // A stalled camera or background tab cannot finish a hold or prove a release.
    if (!hand.latched) hand.since = null;
    hand.missingSince = null;
  }
  hand.lastFrame = now;
  hand.videoTime = video.currentTime;
  try {
    var result = hand.recognizer.recognizeForVideo(video, now);
    var side = handSide(result, (video.videoWidth || 4) / (video.videoHeight || 3));
    if (side) { side.t = now; Cam.sides.push(side); }
    while (Cam.sides.length && now - Cam.sides[0].t > 3000) Cam.sides.shift();
    var categories = result.gestures[0] || [];
    var threshold = hand.since === null ? 0.65 : 0.55;
    var isVictory = (categories.some(function (gesture) { return gesture.categoryName === 'Victory' && gesture.score >= threshold; }) ||
      hasVictoryLandmarks(result.worldLandmarks[0])) && handInZone(result.landmarks[0]);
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
      '<span class="hf-cam-zone" aria-hidden="true"></span>' +
      '<span class="hf-cam-label">Gestenfeld</span>';
    document.body.appendChild(box);
    Cam.video = box.querySelector('video');
    Cam.overlay = box.querySelector('canvas');
    Cam.octx = Cam.overlay.getContext('2d');
    Cam.work = document.createElement('canvas');
    Cam.work.width = Cam.W; Cam.work.height = Cam.H;
    Cam.wctx = Cam.work.getContext('2d', { willReadFrequently: true });
  }
  var zone = box.querySelector('.hf-cam-zone');
  if (!zone) {   // eigenes Vorschaufenster (phone.html)
    zone = document.createElement('span');
    zone.className = 'hf-cam-zone';
    zone.setAttribute('aria-hidden', 'true');
    Cam.overlay.insertAdjacentElement('afterend', zone);
  }
  zone.style.left = (GESTURE_ZONE.x0 * 100) + '%';
  zone.style.top = (GESTURE_ZONE.y0 * 100) + '%';
  zone.style.width = ((GESTURE_ZONE.x1 - GESTURE_ZONE.x0) * 100) + '%';
  zone.style.height = ((GESTURE_ZONE.y1 - GESTURE_ZONE.y0) * 100) + '%';
  if (!document.getElementById('hf-cam-pose')) {
    var label = document.createElement('span');
    label.id = 'hf-cam-pose';
    label.className = 'hf-cam-pose';
    label.hidden = true;
    box.appendChild(label);
  }
  if (!document.getElementById('hf-cam-side')) {
    var badge = document.createElement('span');
    badge.id = 'hf-cam-side';
    badge.className = 'hf-cam-side';
    badge.hidden = true;
    box.appendChild(badge);
  }
  box.hidden = false;
}

// Auswertung und Vorschau im Seitenverhältnis der Kamera (Smartphone hochkant: 3:4),
// damit Bewegungspunkte und grünes Feld genau über dem Videobild liegen.
function fitCamSize(v) {
  if (!v.videoWidth || !v.videoHeight) return;
  var portrait = v.videoHeight > v.videoWidth;
  var W = portrait ? 60 : 80, H = portrait ? 80 : 60;
  var box = document.getElementById('hf-cam');
  var ratio = v.videoWidth + ' / ' + v.videoHeight;
  if (box && box.style.aspectRatio !== ratio) {
    box.style.aspectRatio = ratio;
    box.style.setProperty('--cam-ratio', (v.videoWidth / v.videoHeight).toFixed(4));
  }
  if (Cam.W === W && Cam.H === H) return;
  Cam.W = Cam.work.width = Cam.overlay.width = W;
  Cam.H = Cam.work.height = Cam.overlay.height = H;
  Cam.prev = null;
  Cam.hist = [];
}

function setZoneActive(active) {
  var box = document.getElementById('hf-cam');
  if (box && box.classList.contains('zone-active') !== active) box.classList.toggle('zone-active', active);
}

function camStep() {
  var v = Cam.video;
  if (!v || v.readyState < 2) return;
  fitCamSize(v);
  var W = Cam.W, H = Cam.H, ctx = Cam.wctx;
  var now = performance.now();
  var o = Cam.octx;
  o.clearRect(0, 0, W, H);
  var posing = camTimerStep(v, now);
  resolvePending(now);
  renderHandSide(now);
  if (posing) {
    Cam.prev = null;
    Cam.hist = [];
    setZoneActive(true);
    return;
  }
  ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1);   // spiegeln: beide Kameras schauen auf die Person, "Hand nach rechts" = rechts im Bild
  ctx.drawImage(v, 0, 0, W, H);
  ctx.restore();
  var px = ctx.getImageData(0, 0, W, H).data;
  var gray = new Uint8Array(W * H), sum = 0;
  for (var i = 0, j = 0; i < gray.length; i++, j += 4) { gray[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8; sum += gray[i]; }
  var mean = sum / gray.length;

  var moving = false;
  if (Cam.prev) {
    var thr = 38 - Cam.sens * 20;                        // Helligkeitsänderung, ab der ein Pixel "bewegt" ist
    // Smartphones regeln die Belichtung nach, sobald eine Hand nah vor die Kamera kommt.
    // Die mittlere Helligkeitsänderung wird abgezogen, damit nicht das ganze Bild als Bewegung zählt.
    var shift = mean - Cam.prevMean;
    // Nur Pixel im Gestenfeld zählen
    var zx0 = Math.round(GESTURE_ZONE.x0 * W), zx1 = Math.round(GESTURE_ZONE.x1 * W);
    var zy0 = Math.round(GESTURE_ZONE.y0 * H), zy1 = Math.round(GESTURE_ZONE.y1 * H);
    var cnt = 0, sx = 0, sy = 0;
    o.fillStyle = 'rgba(255,40,140,0.75)';
    for (var y = zy0; y < zy1; y++) {
      for (var x = zx0; x < zx1; x++) {
        var k = y * W + x;
        if (Math.abs(gray[k] - Cam.prev[k] - shift) > thr) { cnt++; sx += x; sy += y; o.fillRect(x, y, 1, 1); }
      }
    }
    var frac = cnt / ((zx1 - zx0) * (zy1 - zy0));
    moving = frac > 0.012;
    // Nur echte Handbewegung: nicht zu wenig (Rauschen), nicht zu viel (Kamera wackelt)
    if (moving && frac < 0.7) Cam.hist.push({ t: now, x: sx / cnt / W, y: sy / cnt / H });
  }
  Cam.prev = gray;
  Cam.prevMean = mean;
  setZoneActive(moving);
  if (moving) {
    if (now - Cam.lastMotionT > 150) Cam.motionStart = now;
    Cam.lastMotionT = now;
  }

  var last = Cam.last;
  if (last && !last.settled) {
    if (moving) last.quietSince = null;
    else if (last.quietSince === null) last.quietSince = now;
    else if (now - last.quietSince >= RETURN_QUIET) last.settled = true;
  }

  // Verlauf der letzten 650 ms
  while (Cam.hist.length && now - Cam.hist[0].t > SWIPE_WINDOW) Cam.hist.shift();
  var h = Cam.hist;
  if (h.length > 1) {
    o.strokeStyle = returnLocked(now) ? '#9ad0ff' : '#ffd400'; o.lineWidth = 2; o.beginPath();
    o.moveTo(h[0].x * W, h[0].y * H);
    for (var n = 1; n < h.length; n++) o.lineTo(h[n].x * W, h[n].y * H);
    o.stroke();
  }
  if (now - Cam.lastFire < SWIPE_LOCK || h.length < 3) return;

  var swipe = detectSwipe(h);
  if (!swipe) return;
  var dir = swipe.dir;
  var sideFrom = swipe.from - SIDE_BEFORE;
  Cam.hist = [];
  if (last && dir === OPPOSITE[last.dir] && returnLocked(now)) {
    // Rückbewegung der vorigen Geste (gleiche Handseite): verwerfen; die Sperre hält, bis die Hand
    // wieder ruhig war. Zeigt die Hand jetzt die andere Seite, ist es eine neue Geste.
    var side = recentSide(sideFrom);
    if (!side || side === last.side) {
      last.quietSince = null;
      last.settled = false;
      return;
    }
  }
  Cam.lastFire = now;
  Cam.last = { dir: dir, t: now, quietSince: null, settled: false, side: null };
  Cam.pending = { dir: dir, from: sideFrom, t: now };
  resolvePending(now);
}

// Ist die Gegenrichtung der letzten Geste noch gesperrt?
function returnLocked(now) {
  var last = Cam.last;
  if (!last) return false;
  var age = now - last.t;
  if (age < RETURN_MIN) return true;
  if (age >= RETURN_MAX) return false;
  return !last.settled;
}

// Sucht im Verlauf eine zügige, überwiegend gerade Bewegung ({ dir, from } oder null). Langsames Heben oder Senken
// der Hand (Vorbereitung einer Geste) erreicht die Mindestgeschwindigkeit nicht.
function detectSwipe(h) {
  var need = (0.36 - Cam.sens * 0.16) * 0.8;           // nötiger Weg (Anteil der Bildbreite/-höhe), alle Richtungen gleich
  var vmin = 1.1 - Cam.sens * 0.6;                     // nötiges Tempo (Bildbreiten/-höhen pro Sekunde)
  var n = h.length;
  var k = n >= 5 ? 2 : 1;                              // Mittelwert aus 2 Punkten, bei wenigen Punkten Einzelwerte
  var b = avg(h.slice(-k)), bt = (h[n - 1].t + h[n - k].t) / 2;
  for (var i = 0; i + k + 1 < n; i++) {
    var a = avg(h.slice(i, i + k)), at = (h[i].t + h[i + k - 1].t) / 2;
    var dt = (bt - at) / 1000;
    if (dt < 0.08) break;
    var dx = b.x - a.x, dy = b.y - a.y, dir = null;
    if (Math.abs(dx) > need && Math.abs(dx) > 1.5 * Math.abs(dy)) dir = dx > 0 ? 'rechts' : 'links';
    else if (Math.abs(dy) > need && Math.abs(dy) > 1.5 * Math.abs(dx)) dir = dy > 0 ? 'runter' : 'hoch';
    if (dir && Math.hypot(dx, dy) / dt >= vmin) return { dir: dir, from: h[i].t };
  }
  return null;
}

function avg(pts) {
  var x = 0, y = 0;
  for (var i = 0; i < pts.length; i++) { x += pts[i].x; y += pts[i].y; }
  return { x: x / pts.length, y: y / pts.length };
}
