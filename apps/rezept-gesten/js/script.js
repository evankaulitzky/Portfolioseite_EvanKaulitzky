// Gesten- und Sprachsteuerung der Rezept-Slides.
// Originale Logik (Leap-Motion-Gesten + Sprachbefehle -> WebSlides) bleibt erhalten;
// ergänzt um Tastatur, Buttons und ein Steuerungs-Panel, das Gesten/Befehle simuliert.
var cooldown = false;

var target = new EventTarget();

// ---------- Sprachbefehle (Original-Logik) ----------
function speechCommand(text) {
  var t = text.toLowerCase().replace(/ü/g, 'ue').replace(/ä/g, 'ae').replace(/ö/g, 'oe')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  if (/\b(timer|stoppuhr|wecker|countdown|uhr)\b/.test(t)) {
    var reset = /\b(zuruecksetzen|reset|beenden|ausschalten|abbrechen|aus)\b|\bsetz(?:e)?\b.*\bzurueck\b/;
    var pause = /\b(stop|stopp|stoppst|stoppe|stoppen|anhalten|pausieren|pause|pausiere)\b|\bhalt(?:e)?\b.*\ban\b/;
    var start = /\b(start|starten|starte|an|anschalten|fortsetzen|weiter|weiterlaufen)\b|\bsetz(?:e)?\b.*\bfort\b/;
    if (reset.test(t)) return 'timer-reset';
    if (pause.test(t)) return 'timer-stop';
    if (start.test(t)) return 'timer-start';
    return null;
  }
  if (/^(stopp?|stoppen|pause)$/.test(t)) return 'timer-stop';
  if (/\b(anfang|beginn|erster schritt|von vorne)\b/.test(t)) return 'start';
  if (/\b(zurueck|zuruck|vorher|vorherige[rsn]?|vorige[rsn]?|davor|hoch)\b/.test(t)) return 'prev';
  if (/\b(weiter|naechste[rsn]?|nachste[rsn]?|vor|runter)\b/.test(t)) return 'next';
  return null;
}
target.addEventListener('onSpeech', function onSpeech(event) {
  var cmd = speechCommand(event.detail.recognized);
  if (cmd === 'timer-start') { startRecipeTimer(); return; }
  if (cmd === 'timer-stop') { stopRecipeTimer(); return; }
  if (cmd === 'timer-reset') { resetRecipeTimer(); return; }
  if (cmd && ws.isMoving) {
    ws.el.addEventListener('ws:slide-change', function () { onSpeech(event); }, { once: true });
    return;
  }
  if (cmd === 'next') ws.goNext();
  else if (cmd === 'prev') ws.goPrev();
  else if (cmd === 'start') ws.goToSlide(0, false);
});

// ---------- Gesten (Original-Logik aus dem Leap.loop-Callback) ----------
function handleGesture(gesture) {
  var swipeDirection = '';
  switch (gesture.type) {
    case 'circle':
      console.log('Circle Gesture');
      break;
    case 'keyTap':
      console.log('Key Tap Gesture');
      break;
    case 'screenTap':
      toggleRecipeTimer();
      break;
    case 'swipe':
      var isHorizontal = Math.abs(gesture.direction[0]) > Math.abs(gesture.direction[1]);
      if (isHorizontal) {
        if (gesture.direction[0] > 0) { swipeDirection = 'rechts'; ws.goPrev(); }
        else { swipeDirection = 'links'; ws.goNext(); }
      } else {
        if (gesture.direction[1] > 0) { swipeDirection = 'hoch'; ws.goNext(); }
        else { swipeDirection = 'runter'; ws.goPrev(); }
      }
      var forward = swipeDirection === 'links' || swipeDirection === 'hoch';
      hfToast(stepEdgeMessage(forward) ||
        ('Geste: Wischen ' + swipeDirection + ' → ' + (forward ? 'nächster' : 'vorheriger') + ' Schritt'));
      break;
  }
}

// Hinweis statt stiller Geste am Anfang/Ende des Rezepts
function stepEdgeMessage(forward) {
  if (forward && ws.currentSlideI_ + 1 >= ws.maxSlide_) return 'Das ist schon der letzte Schritt.';
  if (!forward && ws.currentSlideI_ <= 0) return 'Das ist schon der erste Schritt.';
  return '';
}

function startCoolDown() {
  cooldown = true;
  sleep(1000).then(function () { cooldown = false; });
}
function sleep(time) { return new Promise(function (resolve) { setTimeout(resolve, time); }); }

// ---------- Leap Motion: nur auf Klick laden/verbinden ----------
// Die Bibliothek verbindet sich per WebSocket mit dem lokalen Leap-Dienst (ws://127.0.0.1:6437)
// und würde ohne Gerät endlos alle 500 ms neu verbinden. Daher: erst auf Klick, und nach
// kurzer Wartezeit ohne Verbindung wird sauber abgebrochen.
var leapController = null;
function connectLeap(onStatus) {
  if (leapController) { try { leapController.disconnect(); } catch (e) {} leapController = null; onStatus('Leap Motion getrennt.', false); return; }
  onStatus('Lade Leap-Motion-Bibliothek …', true);
  var go = function () {
    var connected = false;
    leapController = Leap.loop({ enableGestures: true }, function (frame) {
      if (frame.valid && !cooldown) {
        var gesture = frame.gestures.find(function (gesture) {
          return gesture.type === 'screenTap' || (gesture.type === 'swipe' && gesture.state === 'stop');
        });
        if (gesture) {
          startCoolDown();
          handleGesture(gesture);
        }
      }
    });
    leapController.on('connect', function () { connected = true; onStatus('Verbunden mit dem Leap-Motion-Dienst – Hand über den Sensor halten.', true); });
    leapController.on('deviceStreaming', function () { onStatus('Leap Motion aktiv – Wischen/Tippen in der Luft steuert die Schritte.', true); });
    setTimeout(function () {
      if (!connected && leapController) {
        try { leapController.disconnect(); } catch (e) {}
        leapController = null;
        onStatus('Kein Leap-Motion-Dienst gefunden. Die Gesten lassen sich über die Buttons simulieren.', false);
      }
    }, 2500);
  };
  if (window.Leap) { go(); return; }
  var s = document.createElement('script');
  s.src = 'js/leap-1.0.0.min.js';
  s.onload = go;
  s.onerror = function () { onStatus('Leap-Bibliothek konnte nicht geladen werden.', false); };
  document.head.appendChild(s);
}

// ---------- Oberfläche: Leiste, Panel, Toast, Tastatur ----------
var toastTimer = null;
function hfToast(msg) {
  var t = document.getElementById('hf-toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1800);
}

function store(key, val) {
  try { if (val === undefined) return window.localStorage.getItem(key); window.localStorage.setItem(key, val); } catch (e) { return null; }
}

function simulateSwipe(dir) {
  var d = { links: [-1, 0, 0], rechts: [1, 0, 0], hoch: [0, 1, 0], runter: [0, -1, 0] }[dir];
  if (d) handleGesture({ type: 'swipe', direction: d });
}
function simulateSpeech(text) {
  target.dispatchEvent(new CustomEvent('onSpeech', { detail: { recognized: text, source: 'button' } }));
}

function buildUI() {
  var bar = document.createElement('nav');
  bar.className = 'hf-bar';
  bar.setAttribute('aria-label', 'Rezeptsteuerung');
  bar.innerHTML =
    '<a href="index.html" aria-label="Rezeptauswahl" title="Zur Rezeptauswahl (Esc)">← <span class="lbl">Rezepte</span></a>' +
    '<button type="button" data-act="prev" aria-label="Vorheriger Schritt" title="Vorheriger Schritt (← / ↑)">‹ <span class="lbl">Zurück</span></button>' +
    '<span class="hf-count" id="hf-count"><span id="hf-step" aria-live="polite"></span><progress aria-label="Rezeptfortschritt"></progress></span>' +
    '<button type="button" class="primary" data-act="next" title="Nächster Schritt (→ / ↓ / Leertaste)">Weiter ›</button>' +
    '<button type="button" data-act="timer" title="Koch-Timer (T)">Timer</button>' +
    '<button type="button" data-act="panel" aria-expanded="false" aria-controls="hf-panel" title="Gesten- und Sprachsteuerung (H)">Steuerung</button>';
  document.body.appendChild(bar);

  var panel = document.createElement('aside');
  panel.className = 'hf-panel';
  panel.id = 'hf-panel';
  panel.hidden = true;
  panel.innerHTML =
    '<button type="button" class="close" data-act="panel" aria-label="Schließen">&times;</button>' +
    '<h2 id="hf-panel-title">Freihändig steuern</h2>' +
    '<section><h3>Webcam</h3>' +
    '<p>Wische im <b>grünen Feld</b> der Kameravorschau. Der gelbe Punkt folgt deiner Hand. Zeige beim Wischen die <b>Handfläche</b> für den nächsten Schritt oder den <b>Handrücken</b> für den vorherigen. Die Wischrichtung ist egal. Für den Timer zwei Finger als V im Feld halten und die Hand anschließend kurz senken.</p>' +
    '<p class="hf-note">Solange das Handmodell lädt, gilt die Richtung: links oder hoch = weiter, rechts oder runter = zurück.</p>' +
    '<div class="row"><button type="button" id="hf-cam-btn" class="primary">Kamera einschalten</button></div>' +
    '<label class="hf-range">Empfindlichkeit <input type="range" id="hf-cam-sens" min="0" max="100" value="50"></label>' +
    '<div class="status" id="hf-cam-status" role="status"></div></section>' +
    '<section><h3>Smartphone als Kamera</h3>' +
    '<div class="row"><button type="button" id="hf-phone-btn">Handy verbinden</button></div>' +
    '<div id="hf-phone-box" hidden>' +
      '<div class="hf-qr" id="hf-qr"></div>' +
      '<ol class="hf-steps">' +
        '<li>Handy ins <b>selbe WLAN</b> wie diesen PC.</li>' +
        '<li>QR-Code mit der Handy-Kamera scannen (oder Adresse eintippen): <br><code id="hf-phone-url"></code></li>' +
        '<li>Warnung „Verbindung nicht privat“: <b>Erweitert → Weiter</b> tippen (eigenes Zertifikat dieses PCs).</li>' +
        '<li>„Kamera starten“ tippen und Zugriff erlauben.</li>' +
      '</ol>' +
    '</div>' +
    '<div class="status" id="hf-phone-status" role="status"></div></section>' +
    '<section><h3>Sprache <span lang="de">Deutsch</span></h3>' +
    '<p id="hf-mic-help">Im Online-Modus verarbeitet der Sprachdienst deines Browsers die Aufnahme.</p>' +
    '<div class="row"><button type="button" id="hf-mic">Mikrofon offline einschalten</button>' +
    '<button type="button" id="hf-mic-online" aria-describedby="hf-mic-help">Online-Mikrofon einschalten</button></div>' +
    '<div class="status" id="hf-mic-status" role="status"></div>' +
    '<div class="status" id="hf-mic-feedback" role="status" hidden></div>' +
    '<details><summary>Sprachbefehle ausprobieren</summary><div class="row">' +
      '<button type="button" data-say="weiter">„Weiter“</button>' +
      '<button type="button" data-say="zurück">„Zurück“</button>' +
      '<button type="button" data-say="timer starten">„Timer starten“</button>' +
      '<button type="button" data-say="timer stoppen">„Timer stoppen“</button>' +
      '<button type="button" data-say="timer fortsetzen">„Timer fortsetzen“</button>' +
      '<button type="button" data-say="timer zurücksetzen">„Timer zurücksetzen“</button>' +
      '<button type="button" data-say="zum anfang">„Zum Anfang“</button>' +
    '</div></details></section>' +
    '<details><summary>Leap Motion und Gesten testen</summary><div class="row">' +
      '<button type="button" data-swipe="links" title="Wischen links = weiter">Geste: Wischen links</button>' +
      '<button type="button" data-swipe="rechts" title="Wischen rechts = zurück">Geste: Wischen rechts</button>' +
      '<button type="button" data-swipe="hoch" title="Wischen hoch = weiter">Wischen hoch</button>' +
      '<button type="button" data-swipe="runter" title="Wischen runter = zurück">Wischen runter</button>' +
      '<button type="button" data-tap title="Tippen in die Luft = Timer">Geste: Tippen (Timer)</button>' +
      '<button type="button" data-cam="weiter" title="Kamera: Wischen mit der Handfläche = weiter">Kamera: Handfläche</button>' +
      '<button type="button" data-cam="zurueck" title="Kamera: Wischen mit dem Handrücken = zurück">Kamera: Handrücken</button>' +
    '</div>' +
    '<div class="row"><button type="button" id="hf-leap">Leap Motion verbinden</button></div>' +
    '<div class="status" id="hf-leap-status" role="status"></div></details>' +
    '<details><summary>Tastatur und Touch</summary>' +
    '<p><kbd>→</kbd>/<kbd>↓</kbd>/<kbd>Leertaste</kbd> weiter · <kbd>←</kbd>/<kbd>↑</kbd> zurück · <kbd>T</kbd> Timer · <kbd>Pos1</kbd> Anfang · <kbd>H</kbd> Steuerung · <kbd>Esc</kbd> Rezeptauswahl</p>' +
    '<p>Touchscreen: nach oben oder links wischen = weiter, nach unten oder rechts = zurück.</p></details>';
  panel.setAttribute('aria-labelledby', 'hf-panel-title');
  document.body.appendChild(panel);

  var toast = document.createElement('div');
  toast.className = 'hf-toast'; toast.id = 'hf-toast'; toast.setAttribute('role', 'status');
  document.body.appendChild(toast);

  var panelBtn = bar.querySelector('[data-act="panel"]');
  function setPanel(open) {
    panel.hidden = !open;
    panelBtn.setAttribute('aria-expanded', String(open));
    store('hf-panel', open ? '1' : '0');
  }
  setPanel(store('hf-panel') === '1');

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'prev') ws.goPrev();
    else if (act === 'next') ws.goNext();
    else if (act === 'timer') toggleRecipeTimer();
    else if (act === 'timer-reset') {
      resetRecipeTimer();
      bar.querySelector('[data-act="timer"]').focus();
    }
    else if (act === 'panel') {
      setPanel(panel.hidden);
      (panel.hidden ? panelBtn : panel.querySelector('.close')).focus();
    }
    else if (b.hasAttribute('data-swipe')) simulateSwipe(b.getAttribute('data-swipe'));
    else if (b.hasAttribute('data-tap')) handleGesture({ type: 'screenTap' });
    else if (b.hasAttribute('data-cam')) applyCameraGesture(b.getAttribute('data-cam'));
    else if (b.hasAttribute('data-say')) simulateSpeech(b.getAttribute('data-say'));
  });

  var micBtn = document.getElementById('hf-mic');
  var micOnline = document.getElementById('hf-mic-online');
  var micStatus = document.getElementById('hf-mic-status');
  var micFeedback = document.getElementById('hf-mic-feedback');
  var hasSpeechRecognition = Boolean(voiceRecognition());
  function micState(msg, on) {
    micStatus.textContent = msg;
    var online = Boolean(on && voiceSession.online);
    var offline = Boolean(on && !online);
    micBtn.disabled = !hasSpeechRecognition || online;
    micOnline.disabled = !hasSpeechRecognition || offline;
    micBtn.classList.toggle('on', offline);
    micOnline.classList.toggle('on', online);
    micBtn.textContent = offline ? 'Mikrofon ausschalten' : 'Mikrofon offline einschalten';
    micOnline.textContent = online ? 'Mikrofon ausschalten' : 'Online-Mikrofon einschalten';
  }
  function showMicFeedback(msg) {
    if (micFeedback.textContent !== msg) micFeedback.textContent = msg;
    micFeedback.hidden = !msg;
  }
  if (!hasSpeechRecognition) {
    micState('Dieser Browser bietet keine Spracherkennung. Öffne das Rezept in Chrome oder Edge.', false);
  }
  function toggleVoice(online) {
    if (voiceSession) stopVoice(micState, showMicFeedback);
    else startVoice(micState, showMicFeedback, online);
  }
  micBtn.addEventListener('click', function () { toggleVoice(false); });
  micOnline.addEventListener('click', function () { toggleVoice(true); });

  // Kamera-Gesten
  var camBtn = document.getElementById('hf-cam-btn');
  var camStatus = document.getElementById('hf-cam-status');
  var camSens = document.getElementById('hf-cam-sens');
  var camPreviewShown = false;
  function camState(msg, on) {
    camStatus.textContent = msg;
    camBtn.classList.toggle('on', !!on);
    camBtn.textContent = on ? 'Kamera ausschalten' : 'Kamera einschalten';
    if (!on || !Cam.stream) { camPreviewShown = false; return; }
    if (camPreviewShown) {
      hfToast(Cam.handTracking ? 'Wische mit der Handfläche für weiter, mit dem Handrücken für zurück.'
        : 'Handerkennung nicht verfügbar. Wische nach links für weiter oder rechts für zurück.');
      return;
    }
    camPreviewShown = true;
    // Auf dem Smartphone verdeckt das Panel die Vorschau mit dem grünen Gestenfeld
    if (window.matchMedia('(max-width: 720px), (max-aspect-ratio: 4/5)').matches) {
      setPanel(false);
      panelBtn.focus();
    }
    hfToast('Kamera aktiv. Die Handerkennung startet …');
  }
  function applyCameraGesture(dir) {
    if (dir === 'tippen') { toggleRecipeTimer(); return; }
    // Die Kamera entprellt Wischgesten selbst. WebSlides ignoriert weitere
    // Befehle während der Animation, deshalb erst danach die Schrittgrenze prüfen.
    if (ws.isMoving) {
      ws.el.addEventListener('ws:slide-change', function () { applyCameraGesture(dir); }, { once: true });
      return;
    }
    if (dir === 'weiter' || dir === 'zurueck') {
      // Kamera: Handfläche = weiter, Handrücken = zurück (Wischrichtung egal)
      var forward = dir === 'weiter';
      var edge = stepEdgeMessage(forward);
      if (edge) { hfToast(edge); return; }
      if (forward) ws.goNext(); else ws.goPrev();
      hfToast(forward ? 'Handfläche → nächster Schritt' : 'Handrücken → vorheriger Schritt');
      return;
    }
    simulateSwipe(dir);
  }
  camBtn.addEventListener('click', function () {
    if (camRunning()) stopCam(camState);
    else startCam(camState, applyCameraGesture);
  });
  var savedSens = store('hf-cam-sens');
  if (savedSens !== null && savedSens !== undefined && savedSens !== '') camSens.value = savedSens;
  Cam.sens = camSens.value / 100;
  camSens.addEventListener('input', function () { Cam.sens = camSens.value / 100; store('hf-cam-sens', camSens.value); });
  // Eine Kamera bleibt über alle Schritte eines Rezepts geöffnet.

  // Smartphone als Kamera: Gesten kommen über den lokalen Server (Handy-Brücke) an
  var phoneBtn = document.getElementById('hf-phone-btn');
  var phoneBox = document.getElementById('hf-phone-box');
  var phoneStatus = document.getElementById('hf-phone-status');
  var localPhoneServer = location.protocol === 'http:' &&
    (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
  var phonePoll = null, phoneSeq = -1, phoneRequest = null, phoneQueue = [];
  function drainPhoneQueue() {
    while (phoneQueue.length && !ws.isMoving) applyCameraGesture(phoneQueue.shift());
  }
  ws.el.addEventListener('ws:slide-change', drainPhoneQueue);
  function phoneOff(msg) {
    clearTimeout(phonePoll);
    if (phoneRequest) phoneRequest.abort();
    phonePoll = null; phoneSeq = -1; phoneRequest = null; phoneQueue = [];
    phoneBox.hidden = true; phoneBtn.classList.remove('on'); phoneBtn.textContent = 'Handy verbinden';
    phoneStatus.textContent = msg || '';
    store('hf-phone', '0');
  }
  function updatePhoneConnection(connected) {
    phoneBox.classList.toggle('connected', Boolean(connected));
    var message = connected ? 'Handy verbunden. Gesten steuern jetzt das Rezept.' : 'Warte auf das Handy …';
    if (phoneStatus.textContent !== message) phoneStatus.textContent = message;
  }
  async function phoneOn() {
    var session = new AbortController();
    phoneRequest = session;
    phoneStatus.textContent = 'Verbindung wird vorbereitet …';
    phoneBtn.textContent = 'Verbindung abbrechen';
    try {
      var response = await fetch('../../api/phone/info', { cache: 'no-store', signal: session.signal });
      var info = await response.json();
      if (phoneRequest !== session) return;
      if (!info.ok || !info.url) { phoneOff('Handy-Brücke nicht verfügbar' + (info.error ? ' (' + info.error + ')' : '') + '.'); return; }
      phoneBtn.classList.add('on'); phoneBtn.textContent = 'Handy trennen';
      phoneBox.hidden = false;
      document.getElementById('hf-phone-url').textContent = info.url;
      var qrEl = document.getElementById('hf-qr');
      try {
        var qr = qrcode(0, 'M'); qr.addData(info.url); qr.make();
        qrEl.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      } catch (e) { qrEl.textContent = ''; }
      phoneSeq = info.seq;
      updatePhoneConnection(info.connected);
      store('hf-phone', '1');
      pollPhone(session);
    } catch (error) {
      if (phoneRequest === session) phoneOff('Nur verfügbar, wenn die Galerie über „Projektgalerie starten.cmd“ läuft.');
    }
  }
  async function pollPhone(session) {
    try {
      var response = await fetch('../../api/phone/events?since=' + phoneSeq, { cache: 'no-store', signal: session.signal });
      var d = await response.json();
      if (phoneRequest !== session) return;
      (d.events || []).forEach(function (ev) {
        if (ev.id <= phoneSeq) return;
        phoneSeq = ev.id;
        if (ev.dir === 'tippen') applyCameraGesture(ev.dir);
        else phoneQueue.push(ev.dir);
      });
      if (typeof d.seq === 'number' && d.seq > phoneSeq) phoneSeq = d.seq;
      updatePhoneConnection(d.connected);
      drainPhoneQueue();
      phonePoll = setTimeout(pollPhone, 250, session);
    } catch (error) {
      if (phoneRequest === session) phoneOff('Verbindung zum Galerie-Server verloren.');
    }
  }
  if (localPhoneServer) {
    phoneBtn.addEventListener('click', function () { if (phoneRequest) phoneOff('Handy getrennt.'); else phoneOn(); });
    if (store('hf-phone') === '1') phoneOn();
  } else {
    phoneBtn.disabled = true;
    phoneStatus.textContent = 'Die Handy-Brücke läuft lokal unter Windows über „Projektgalerie starten.cmd“. Verwende online die Kamera des Geräts, auf dem das Rezept geöffnet ist.';
  }

  var leapBtn = document.getElementById('hf-leap');
  var leapStatus = document.getElementById('hf-leap-status');
  leapBtn.addEventListener('click', function () {
    connectLeap(function (msg, on) {
      leapStatus.textContent = msg;
      leapBtn.classList.toggle('on', !!on);
      leapBtn.textContent = on ? 'Leap Motion trennen' : 'Echte Leap Motion verbinden';
    });
  });

  // Tastatur: WebSlides (vertikal) kennt ↑/↓, Leertaste, Bild↑/↓, Pos1/Ende.
  // Ergänzt: ←/→ entsprechend den horizontalen Wischgesten, T = Timer, H = Panel, Esc = Übersicht.
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    if (e.key === 'ArrowRight') { ws.goNext(); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { ws.goPrev(); e.preventDefault(); }
    else if (e.key === 't' || e.key === 'T') { toggleRecipeTimer(); }
    else if (e.key === 'h' || e.key === 'H') { panelBtn.click(); }
    else if (e.key === 'Escape') { if (!panel.hidden) panelBtn.click(); else location.href = 'index.html'; }
  });

  // Schrittzähler
  var count = document.getElementById('hf-step');
  var progress = bar.querySelector('progress');
  var prev = bar.querySelector('[data-act="prev"]');
  var next = bar.querySelector('[data-act="next"]');
  progress.max = ws.maxSlide_;
  function upd(i) {
    count.textContent = (i + 1) + ' / ' + ws.maxSlide_;
    progress.value = i + 1;
    prev.disabled = i === 0;
    next.disabled = i + 1 === ws.maxSlide_;
  }
  ws.el.addEventListener('ws:slide-change', function (e) { upd(e.detail.currentSlide0); });
  upd(Math.max(0, ws.currentSlideI_));
  renderRecipeTimer();

  window.addEventListener('pagehide', function () {
    stopCam();
    if (voiceSession) stopVoice(micState, showMicFeedback);
    if (leapController) leapController.disconnect();
  });
}

// Schrittnummern in die Karten schreiben (vor dem Start von WebSlides, solange die DOM-Reihenfolge stimmt)
(function () {
  var secs = document.querySelectorAll('#webslides > section');
  for (var i = 0; i < secs.length; i++) {
    var c = secs[i].querySelector('.step-container');
    if (c) {
      var n = document.createElement('span');
      n.className = 'num';
      n.textContent = 'Schritt ' + (i + 1) + ' von ' + secs.length;
      c.insertBefore(n, c.firstChild);
    }
  }
})();

// ---------- Touchscreen ----------
// WebSlides wertet auf Smartphones nur waagerechtes Wischen aus; senkrechtes Wischen scrollte die
// Seite nur ins Leere und sie sprang zurück. Dieses Plugin ersetzt das WebSlides-Touch-Plugin:
// nach oben/links wischen = nächster Schritt, nach unten/rechts = vorheriger (wie die Kamera-Gesten).
// Ist der Text eines Schritts länger als der Bildschirm, wird zuerst gescrollt, am Textende geblättert.
function RecipeTouch(slides) {
  this.isEnabled = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  if (!this.isEnabled) return;
  document.documentElement.classList.add('hf-touch');
  var start = null;
  document.addEventListener('touchstart', function (e) {
    start = null;
    if (e.touches.length !== 1 || slides.isDisabled()) return;
    if (e.target.closest('.hf-bar, .hf-panel, #timerbox, .hf-cam, input, select, textarea')) return;
    var t = e.touches[0];
    var box = e.target.closest('.step-container');
    start = {
      x: t.clientX, y: t.clientY, time: Date.now(),
      canScrollUp: !!box && box.scrollTop > 1,
      canScrollDown: !!box && box.scrollTop + box.clientHeight < box.scrollHeight - 1
    };
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!start) return;
    if (e.touches.length !== 1) { start = null; return; }
    var dy = e.touches[0].clientY - start.y;
    var scrollsText = dy < 0 ? start.canScrollDown : start.canScrollUp;
    if (!scrollsText && e.cancelable) e.preventDefault();   // kein Gummiband, die Geste blättert
  }, { passive: false });
  document.addEventListener('touchcancel', function () { start = null; });
  document.addEventListener('touchend', function (e) {
    var s = start;
    start = null;
    if (!s || !e.changedTouches.length || slides.isDisabled()) return;
    var t = e.changedTouches[0];
    var dx = t.clientX - s.x, dy = t.clientY - s.y;
    var adx = Math.abs(dx), ady = Math.abs(dy), dist = Math.max(adx, ady);
    var speed = dist / Math.max(1, Date.now() - s.time);
    if (dist < 50 && !(dist >= 24 && speed > 0.5)) return;   // kurzer Wisch oder schneller Schnipser
    var forward;
    if (ady > adx * 1.2) {
      if (dy < 0 ? s.canScrollDown : s.canScrollUp) return;   // es wurde Text gescrollt
      forward = dy < 0;
    } else if (adx > ady * 1.2) {
      forward = dx < 0;
    } else return;
    var edge = stepEdgeMessage(forward);
    if (edge) hfToast(edge);
    else if (forward) slides.goNext();
    else slides.goPrev();
  });
}
WebSlides.registerPlugin('touch', RecipeTouch);

window.ws = new WebSlides({ showIndex: false, loop: false });
buildUI();
