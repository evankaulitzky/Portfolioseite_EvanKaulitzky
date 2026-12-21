(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const settingsKey = 'surroundnotify.settings.v1';
  const eventsKey = 'surroundnotify.events.v1';
  const requiredFrames = 8;
  const frameMs = 60;
  const colors = [
    { value: '#BB86FC', name: 'Violett' },
    { value: '#03DAC5', name: 'Türkis' },
    { value: '#CF6679', name: 'Rosé' },
    { value: '#FFB74D', name: 'Orange' },
    { value: '#81C784', name: 'Grün' },
  ];
  const phrases = [
    'Hey, der Kaffee ist fertig!',
    'Kannst du mir bitte das Salz geben?',
    'Es hat gerade jemand an der Tür geklingelt.',
    'Regnet es draußen?',
    'Ich gehe kurz einkaufen.',
    'Hast du das auch gehört?',
  ];
  const defaults = {
    vibration: true, flash: true, saveHistory: true, light: false,
    sensitivity: 30, alertColor: colors[0].value, alertDuration: 2000,
  };
  const pageIds = ['uebersicht', 'verlauf', 'einstellungen', 'ueber-die-app'];
  const nav = [...document.querySelectorAll('nav a')];
  const settingsInputs = [...document.querySelectorAll('[data-setting]')];
  const number = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dateTime = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  }

  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { /* Keep the in-memory state usable in a restricted browser. */ }
  }

  const storedSettings = load(settingsKey, {});
  const settings = { ...defaults, ...storedSettings };
  for (const key of ['sensitivity', 'alertDuration']) {
    if (!Number.isFinite(settings[key])) settings[key] = defaults[key];
  }
  settings.sensitivity = clamp(settings.sensitivity, 0, 100);
  settings.alertDuration = clamp(settings.alertDuration, 500, 5000);
  if (!colors.some(color => color.value === settings.alertColor)) settings.alertColor = defaults.alertColor;

  const storedEvents = load(eventsKey, []);
  let events = Array.isArray(storedEvents)
    ? storedEvents.filter(item => item && Number.isFinite(item.timestamp) && typeof item.transcript === 'string')
    : [];
  let nextId = events.reduce((id, item) => Math.max(id, Number(item.id) || 0), 0) + 1;
  let tickId = null;
  let autoId = null;
  let alertId = null;
  let visualId = null;
  let bannerId = null;
  let example = null;
  let phraseIndex = 0;
  let autoIndex = 0;
  let aboveCount = 0;
  let quietCount = 0;
  let alarmActive = false;
  let lastLevel = 0;
  const transcriptHint = $('transcript').textContent;
  let lastConversation = null;
  let recentConversations = [];
  let disconnectSpeech = null;
  let micVersion = 0;
  let micPhase = 'off';
  let micStream = null;
  let audioContext = null;
  let analyser = null;
  let audioSamples = null;
  let vibrating = false;
  let hardwareVibration = false;
  let flashing = false;

  const bars = Array.from({ length: 36 }, () => document.createElement('i'));
  $('waveform').append(...bars);
  const wave = bars.map(() => 0);
  const colorInputs = colors.map(color => {
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'alert-color';
    input.value = color.value;
    input.className = 'color-choice';
    input.style.setProperty('--swatch', color.value);
    input.setAttribute('aria-label', color.name);
    input.addEventListener('change', () => {
      settings.alertColor = color.value;
      storeSettings();
    });
    $('color-options').append(input);
    return input;
  });

  function storeSettings() {
    save(settingsKey, settings);
    renderSettings();
  }

  function renderPage() {
    const fragment = location.hash.slice(1);
    const current = pageIds.includes(fragment) ? fragment : pageIds[0];
    for (const id of pageIds) $(id).hidden = id !== current;
    for (const link of nav) {
      if (link.hash === '#' + current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (current === 'verlauf') renderHistory();
  }

  function renderService() {
    const listening = tickId !== null;
    $('service-state').dataset.active = String(listening);
    $('service-label').textContent = listening ? 'Erkennung läuft'
      : micPhase === 'off' ? 'Erkennung pausiert' : 'Erkennung startet …';
    $('toggle-listening').hidden = !listening || micPhase !== 'off';
    $('source-label').textContent = micPhase === 'off' ? (listening ? 'Simulation' : 'Mikrofon aus') : 'Live-Mikrofon';
    $('mic-state').textContent = {
      off: 'Aus', pending: 'Wartet auf Freigabe', active: 'Aktiv',
    }[micPhase];
    $('toggle-mic').textContent = {
      off: 'Live-Text starten', pending: 'Anfrage abbrechen', active: 'Mikrofon ausschalten',
    }[micPhase];
    $('auto-demo').disabled = micPhase !== 'off';
  }

  function renderSettings() {
    for (const input of settingsInputs) input.checked = Boolean(settings[input.dataset.setting]);
    $('save-transcripts').disabled = !settings.saveHistory;
    if (!settings.saveHistory) $('save-transcripts').checked = false;
    $('save-label').textContent = settings.saveHistory ? 'Live-Text im Verlauf speichern' : 'Verlauf in den Einstellungen deaktiviert';
    for (const input of colorInputs) input.checked = input.value === settings.alertColor;
    $('duration-slider').value = settings.alertDuration;
    $('duration-value').textContent = number.format(settings.alertDuration / 1000) + ' s';
    $('sensitivity-slider').value = settings.sensitivity;
    $('sensitivity-value').textContent = settings.sensitivity + ' %';
    document.documentElement.dataset.theme = settings.light ? 'light' : 'dark';
    $('signal-card').style.setProperty('--alert-color', settings.alertColor);
    renderMeter(lastLevel);
    renderFeedback();
  }

  function renderHistory() {
    const list = $('history-list');
    list.hidden = !events.length;
    $('history-empty').hidden = Boolean(events.length);
    $('delete-history').disabled = !events.length;
    list.replaceChildren(...events.map(event => {
      const row = document.createElement('li');
      const title = document.createElement('strong');
      const time = document.createElement('time');
      const transcript = document.createElement('p');
      title.textContent = event.eventType === 'CONVERSATION'
        ? (event.live ? 'Live-Gespräch' : 'Beispielgespräch') : 'Lautes Geräusch';
      const date = new Date(event.timestamp);
      if (Number.isFinite(date.getTime())) {
        time.dateTime = date.toISOString();
        time.textContent = dateTime.format(date);
      }
      transcript.textContent = event.transcript;
      row.append(title, time, transcript);
      return row;
    }));
  }

  function record(eventType, transcript, live = false) {
    if (!settings.saveHistory) return;
    events.unshift({ id: nextId++, timestamp: Date.now(), transcript, eventType, live });
    save(eventsKey, events);
    if (!$('verlauf').hidden) renderHistory();
  }

  function showTranscript(conversation, hint = transcriptHint) {
    const feed = $('transcript-feed');
    if (conversation) {
      feed.href = '#verlauf';
      feed.title = 'Verlauf öffnen';
    } else {
      feed.removeAttribute('href');
      feed.removeAttribute('title');
    }

    // Keep repeated sentences, but don't repeat the current result above itself.
    const previous = conversation ? recentConversations
      .filter(item => item !== conversation && item.live === conversation.live)
      .slice(0, 4).reverse() : [];
    $('previous-transcripts').replaceChildren(...previous.map(item => {
      const line = document.createElement('span');
      line.textContent = item.text;
      return line;
    }));
    $('transcript').textContent = conversation?.text || hint;
    $('transcript').classList.toggle('has-text', Boolean(conversation));
    $('transcript-type').textContent = conversation?.label || '';
  }

  function conversationResult(text, final, live) {
    if (!text) return;
    if (live) text = text[0].toLocaleUpperCase('de-DE') + text.slice(1);
    const label = live ? (final ? 'Live-Gespräch' : 'Vorläufig') : 'Beispielgespräch';
    const conversation = { text, label, live };
    if (final) {
      recentConversations.unshift(conversation);
      recentConversations.length = Math.min(recentConversations.length, 5);
    }
    showTranscript(conversation);
    if (live || final) lastConversation = conversation;
    if (!final) {
      if (live) showVisualAlert();
      return;
    }
    $('speech-status').textContent = label + ': ' + text;
    if (!live || $('save-transcripts').checked) record('CONVERSATION', text, live);
    notify('CONVERSATION');
  }

  function threshold() {
    return 9 - 0.04 * settings.sensitivity;
  }

  function renderMeter(level) {
    const thresholdValue = threshold();
    $('meter').setAttribute('aria-valuenow', level.toFixed(1));
    $('meter-fill').style.width = (level / 12 * 100) + '%';
    $('meter-threshold').style.left = (thresholdValue / 12 * 100) + '%';
    $('rms-value').textContent = number.format(level);
    $('threshold-value').textContent = number.format(thresholdValue);
    $('frame-value').textContent = aboveCount + ' / ' + requiredFrames;
    bars.forEach((bar, index) => bar.style.setProperty('--height', (wave[index] / 12 * 94) + '%'));
  }

  function renderFeedback() {
    const visual = $('signal-card').classList.contains('has-alert');
    $('visual-state').dataset.on = String(visual);
    $('visual-state').textContent = visual ? 'Aktiv' : 'Bereit';
    $('vibration-state').dataset.on = String(vibrating && settings.vibration);
    $('vibration-state').textContent = !settings.vibration ? 'Aus' : vibrating && !hardwareVibration ? 'Simuliert aktiv' : vibrating ? 'Aktiv' : 'Bereit';
    $('flash-state').dataset.on = String(flashing && settings.flash);
    $('flash-state').textContent = !settings.flash ? 'Aus' : flashing ? 'Simuliert aktiv' : 'Simulation';
  }

  function showVisualAlert() {
    clearTimeout(visualId);
    $('signal-card').classList.add('has-alert');
    visualId = setTimeout(clearVisualAlert, settings.alertDuration);
    renderFeedback();
  }

  function clearVisualAlert() {
    clearTimeout(visualId);
    $('signal-card').classList.remove('has-alert');
    renderFeedback();
  }

  function clearDeviceAlert() {
    clearTimeout(alertId);
    alertId = null;
    if (hardwareVibration) {
      try { navigator.vibrate(0); } catch { /* Vibration is optional. */ }
    }
    vibrating = false;
    hardwareVibration = false;
    flashing = false;
    renderFeedback();
  }

  function notify(eventType) {
    clearDeviceAlert();
    showVisualAlert();
    vibrating = settings.vibration;
    flashing = settings.flash;
    if (vibrating && typeof navigator.vibrate === 'function') {
      try { hardwareVibration = navigator.vibrate(eventType === 'LOUD_SOUND' ? [150, 80, 150, 80, 150] : 200); }
      catch { /* The dashboard still shows the configured vibration. */ }
    }
    alertId = setTimeout(clearDeviceAlert, settings.alertDuration);
    renderFeedback();
  }

  function hideBanner() {
    clearTimeout(bannerId);
    bannerId = null;
    $('alarm-banner').hidden = true;
  }

  function clearSignal() {
    lastLevel = 0;
    aboveCount = 0;
    quietCount = 0;
    alarmActive = false;
    wave.fill(0);
    hideBanner();
    clearVisualAlert();
    clearDeviceAlert();
    renderMeter(0);
  }

  function detectSound(level) {
    if (level >= threshold()) {
      aboveCount = Math.min(requiredFrames, aboveCount + 1);
      quietCount = 0;
    } else {
      aboveCount = 0;
      quietCount += 1;
      if (quietCount >= requiredFrames) alarmActive = false;
    }
    if (aboveCount < requiredFrames || alarmActive) return;
    alarmActive = true;
    const live = micPhase === 'active';
    const label = live ? 'Live-Mikrofon' : 'Simulierter Alarm';
    $('alarm-caption').textContent = label + ' · Pegel ' + number.format(level);
    $('alarm-banner').hidden = false;
    clearTimeout(bannerId);
    bannerId = setTimeout(hideBanner, 4500);
    record('LOUD_SOUND', live ? 'Das Mikrofon hat ein lautes Geräusch erkannt.' : 'Ein lauter Alarm wurde in der Simulation erkannt.');
    notify('LOUD_SOUND');
  }

  function exampleLevel() {
    if (!example) return 0;
    const frame = example.frame++;
    if (example.type === 'alarm') {
      if (frame < 4) return 2 + frame * 1.2;
      if (frame < 25) return 10.6 - (frame % 3) * 0.13;
      if (frame < 29) return 3;
      example = null;
      return 0;
    }

    if (frame % 4 === 0) {
      const wordCount = Math.floor(frame / 4) + 1;
      const complete = wordCount === example.words.length;
      const transcript = example.words.slice(0, wordCount).join(' ');
      conversationResult(transcript, complete, false);
      if (complete) example = null;
    }
    return 2 + (frame % 5) * 0.54;
  }

  function liveLevel() {
    analyser.getFloatTimeDomainData(audioSamples);
    let sum = 0;
    for (const sample of audioSamples) sum += sample * sample;
    const rms = Math.sqrt(sum / audioSamples.length);
    return rms ? clamp((20 * Math.log10(rms) + 60) / 5, 0, 12) : 0;
  }

  function tick() {
    const level = micPhase === 'active' ? liveLevel() : exampleLevel();
    if (micPhase === 'active') updateInput(level);
    wave.shift();
    wave.push(level);
    lastLevel = level;
    detectSound(level);
    renderMeter(level);
  }

  function scheduleAuto() {
    clearInterval(autoId);
    autoId = null;
    if (tickId === null || !$('auto-demo').checked || micPhase !== 'off') return;
    autoId = setInterval(() => {
      if (!example) startExample(autoIndex++ % 3 === 2 ? 'alarm' : 'speech');
    }, 4700);
  }

  function startListening() {
    if (tickId !== null) return;
    // Session context works without storing speech. Never mix examples and microphone input.
    const live = micPhase === 'active';
    recentConversations = settings.saveHistory && (!live || $('save-transcripts').checked)
      ? events.filter(event => event.eventType === 'CONVERSATION' && Boolean(event.live) === live)
        .slice(0, 4).map(event => ({ text: event.transcript, live }))
      : [];
    tickId = setInterval(tick, frameMs);
    scheduleAuto();
    renderService();
  }

  function stopListening(message = '') {
    clearInterval(tickId);
    tickId = null;
    example = null;
    $('auto-demo').checked = false;
    stopMic(message);
    clearSignal();
    showTranscript(lastConversation);
    renderService();
  }

  function startExample(type) {
    if (micPhase !== 'off') stopListening();
    if (example?.type === 'speech') showTranscript(lastConversation);
    startListening();
    aboveCount = 0;
    quietCount = 0;
    alarmActive = false;
    example = {
      type,
      frame: 0,
      words: type === 'speech' ? phrases[phraseIndex++ % phrases.length].split(' ') : [],
    };
    renderService();
  }

  function micStatus(message) {
    if ($('mic-status').textContent !== message) $('mic-status').textContent = message;
    $('mic-status').hidden = !message;
  }

  function stopTracks(stream) {
    stream?.getTracks().forEach(track => track.stop());
  }

  const browserSpeech = window.SpeechRecognition || window.webkitSpeechRecognition;
  let micSource;
  let micTrack;
  let speechVersion = 0;
  let lastSignal = 0;
  let lastSound = 0;
  let inputTimeout;
  let speechModule;
  let speechImportAttempt = 0;
  let speechTimeout;
  let slowStart;

  function stopSpeech() {
    speechVersion++;
    clearTimeout(speechTimeout);
    clearTimeout(slowStart);
    disconnectSpeech?.();
    disconnectSpeech = null;
    $('retry-local').hidden = true;
    $('speech-options').hidden = true;
    $('speech-options').open = false;
  }

  function stopMic(message) {
    micVersion++;
    clearTimeout(inputTimeout);
    micPhase = 'off';
    stopSpeech();
    stopTracks(micStream);
    micStream = micTrack = micSource = null;
    analyser = audioSamples = null;
    if (audioContext && audioContext.state !== 'closed') audioContext.close().catch(() => {});
    audioContext = null;
    $('input-device').hidden = true;
    $('resume-mic').hidden = true;
    $('input-hint').hidden = true;
    $('source-label').dataset.signal = 'false';
    micStatus(message);
    scheduleAuto();
  }

  function updateInput(level) {
    const now = performance.now();
    const paused = audioContext.state !== 'running';
    if (level > 0 && !paused && !micTrack.muted) lastSignal = now;
    if (level > 1 && !paused && !micTrack.muted) lastSound = now;
    const silent = now - lastSignal > 4000;
    const sound = !paused && !micTrack.muted && now - lastSound < 650;
    const label = paused ? 'Ton pausiert' : micTrack.muted ? 'Stumm'
      : silent ? 'Kein Signal' : sound ? 'Ton erkannt' : 'Live-Mikrofon';
    if ($('source-label').textContent !== label) {
      $('source-label').textContent = label;
      $('source-label').dataset.signal = String(sound);
    }
    $('resume-mic').hidden = !paused;
    const hint = paused ? 'Der Browser hat die Audioeingabe angehalten. Tippe auf „Ton aktivieren“.'
      : micTrack.muted ? 'Dein Gerät hat das Mikrofon stummgeschaltet. Prüfe, ob eine andere App es verwendet.'
      : silent ? 'Kein Ton angekommen. Sprich näher am Mikrofon oder prüfe das gewählte Eingabegerät.'
      : '';
    if ($('input-hint').textContent !== hint) $('input-hint').textContent = hint;
    $('input-hint').hidden = !hint;
  }

  function resumeAudio() {
    // Do not await resume(): WebKit may keep its promise pending until another tap.
    if (audioContext && audioContext.state !== 'running') audioContext.resume().catch(() => {});
  }

  async function listInputs(request) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (request !== micVersion) return;
      const inputs = devices.filter(d => d.kind === 'audioinput' && d.deviceId);
      const current = micTrack.getSettings?.().deviceId;
      $('mic-device').replaceChildren(...inputs.map((d, i) =>
        new Option(d.label || 'Mikrofon ' + (i + 1), d.deviceId, false, d.deviceId === current)));
      $('input-device').hidden = inputs.length < 2;
    } catch { /* The default microphone works without a device list. */ }
  }

  function speechUnavailable(message) {
    stopSpeech();
    $('retry-local').hidden = location.protocol === 'file:';
    $('speech-options').hidden = !browserSpeech;
    showTranscript(lastConversation, 'Live-Text nicht verfügbar. Nur die Pegelmessung ist aktiv.');
    micStatus(message);
  }

  async function localText() {
    if (micPhase !== 'active') return;
    resumeAudio();
    stopSpeech();
    const version = speechVersion;
    $('speech-options').hidden = !browserSpeech;
    showTranscript(null, 'Sprachmodell lädt … Der Geräuschpegel ist schon aktiv.');
    micStatus('Die Spracherkennung startet. Bis zu 15 Sekunden Ton bleiben beim Laden im Arbeitsspeicher.');
    const fail = () => {
      if (version !== speechVersion) return;
      speechUnavailable(location.protocol === 'file:'
        ? 'Öffne die App über HTTPS oder „Projektgalerie starten.cmd“.'
        : 'Der Live-Text konnte nicht gestartet werden. Prüfe die Verbindung und tippe auf „Lokalen Live-Text starten“.');
    };
    // Include the module import and first decoder response in the start timeout.
    // Allow slow connections to continue as long as the download advances.
    function watchProgress() {
      clearTimeout(speechTimeout);
      clearTimeout(slowStart);
      slowStart = setTimeout(() => {
        if (version !== speechVersion) return;
        $('retry-local').hidden = false;
        micStatus('Der Start dauert länger. Du kannst weiter warten oder den lokalen Live-Text neu starten.');
      }, 8000);
      speechTimeout = setTimeout(fail, 30000);
    }
    watchProgress();
    try {
      // Avoid reusing a stalled or failed module request on a manual retry.
      const speech = speechModule || await import('./speech.js?v=mic4&try=' + speechImportAttempt++);
      if (version !== speechVersion) return;
      speechModule = speech;
      watchProgress();
      disconnectSpeech = speech.connectSpeech(micSource, (text, final) => {
        if (version === speechVersion) conversationResult(text, final, true);
      }, () => {
        if (version !== speechVersion) return;
        clearTimeout(speechTimeout);
        clearTimeout(slowStart);
        $('retry-local').hidden = true;
        showTranscript(null, 'Sprich jetzt. Deine Worte erscheinen hier.');
        micStatus('Live-Text aktiv. Eine Sprechpause schließt den Satz ab.');
      }, fail, percent => {
        if (version !== speechVersion) return;
        watchProgress();
        $('retry-local').hidden = true;
        $('transcript').textContent = percent >= 100 ? 'Spracherkennung startet …' : 'Sprachmodell lädt · ' + percent + ' %';
        micStatus(percent >= 100 ? 'Das Sprachmodell ist geladen. Die Erkennung startet …'
          : 'Das Sprachmodell lädt. Die Pegelmessung läuft bereits.');
      });
    } catch { fail(); }
  }

  // This optional speech service may send audio to the browser provider. Start it
  // only on a direct click after displaying that notice, never as an automatic retry.
  function useBrowserSpeech() {
    if (micPhase !== 'active' || !browserSpeech) return;
    stopSpeech();
    const version = speechVersion;
    let current;
    let pause;
    let restart;
    let pending = '';
    let retries = 0;

    function finish() {
      clearTimeout(pause);
      if (pending) conversationResult(pending, true, true);
      pending = '';
    }

    function fail(message) {
      if (version !== speechVersion) return;
      finish();
      speechUnavailable(message);
      $('speech-options').open = true;
    }

    function listen() {
      if (version !== speechVersion) return;
      try {
        const recognizer = new browserSpeech();
        current = recognizer;
        recognizer.lang = 'de-DE';
        recognizer.continuous = true;
        recognizer.interimResults = true;
        recognizer.onstart = () => {
          if (version !== speechVersion || current !== recognizer) return;
          clearTimeout(speechTimeout);
          micStatus('Browser-Erkennung aktiv. Dein Browser kann Ton an seinen Anbieter senden.');
          if (!lastConversation) showTranscript(null, 'Sprich jetzt. Deine Worte erscheinen hier.');
        };
        recognizer.onresult = event => {
          if (version !== speechVersion || current !== recognizer) return;
          clearTimeout(speechTimeout);
          clearTimeout(pause);
          pending = '';
          retries = 0;
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            const result = event.results[i];
            const text = result[0].transcript.trim();
            if (result.isFinal) conversationResult(text, true, true);
            else pending = (pending + ' ' + text).trim();
          }
          if (!pending) return;
          conversationResult(pending, false, true);
          // iOS can keep returning interim text indefinitely. Finalize it once
          // after a pause and retire this recognizer before the next sentence.
          pause = setTimeout(() => {
            finish();
            recognizer.onresult = null;
            recognizer.abort();
          }, 1800);
        };
        recognizer.onerror = event => {
          if (current !== recognizer || ['aborted', 'no-speech'].includes(event.error)) return;
          fail('Browser-Erkennung nicht verfügbar. Probiere die lokale Erkennung.');
        };
        recognizer.onend = () => {
          if (version !== speechVersion || current !== recognizer) return;
          clearTimeout(speechTimeout);
          current = null;
          finish();
          if (++retries > 3) return fail('Browser-Erkennung pausiert. Tippe erneut auf „Browser-Erkennung starten“.');
          restart = setTimeout(listen, 300);
        };
        speechTimeout = setTimeout(() => {
          if (current === recognizer) fail('Keine Antwort vom Browser. Starte die lokale Erkennung oder prüfe die Freigabe für Spracherkennung.');
        }, 15000);
        recognizer.start();
      } catch { fail('Browser-Erkennung konnte nicht starten. Probiere die lokale Erkennung.'); }
    }
    disconnectSpeech = () => {
      clearTimeout(pause);
      clearTimeout(restart);
      if (current) {
        current.onend = current.onerror = current.onstart = current.onresult = null;
        try { current.abort(); } catch { /* Already stopped. */ }
      }
    };
    $('retry-local').hidden = false;
    showTranscript(lastConversation, 'Browser-Erkennung startet …');
    micStatus('Gib die Spracherkennung im Browser frei.');
    listen();
  }

  async function startMic(deviceId) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    stopListening();
    if (!navigator.mediaDevices?.getUserMedia || !Audio) {
      micStatus('Öffne die App über HTTPS in Safari, Chrome oder Edge und erlaube den Mikrofonzugriff.');
      return;
    }
    const request = micVersion;
    micPhase = 'pending';
    lastConversation = null;
    showTranscript(null, 'Bitte gib das Mikrofon im Browser frei.');
    micStatus('Bitte erlaube den Mikrofonzugriff. Falls keine Nachfrage erscheint, prüfe die Website-Einstellungen.');
    renderService();
    try {
      // Both calls must run on the original tap, before any import, fetch or await.
      audioContext = new Audio();
      resumeAudio();
      const audio = { noiseSuppression: false, echoCancellation: false, autoGainControl: false };
      if (deviceId) audio.deviceId = { exact: deviceId };
      const opening = navigator.mediaDevices.getUserMedia({ audio }).catch(error => {
        if (request !== micVersion || deviceId || !['OverconstrainedError', 'TypeError'].includes(error.name)) throw error;
        return navigator.mediaDevices.getUserMedia({ audio: true });
      });
      inputTimeout = setTimeout(() => {
        if (request === micVersion && micPhase === 'pending') {
          stopListening('Keine Freigabe erhalten. Erlaube das Mikrofon in den Website-Einstellungen und tippe erneut auf „Live-Text starten“.');
        }
      }, 20000);
      const stream = await opening;
      if (request !== micVersion) {
        stopTracks(stream);
        return;
      }
      clearTimeout(inputTimeout);
      micStream = stream;
      [micTrack] = stream.getAudioTracks();
      if (!micTrack || micTrack.readyState === 'ended') throw new Error('No live audio track');
      micTrack.addEventListener('ended', () => {
        if (request === micVersion) stopListening('Das Mikrofon wurde getrennt. Bitte starte die Erkennung erneut.');
      }, { once: true });
      micSource = audioContext.createMediaStreamSource(stream);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 4096;
      audioSamples = new Float32Array(analyser.fftSize);
      const silent = audioContext.createGain();
      silent.gain.value = 0;
      micSource.connect(analyser);
      analyser.connect(silent);
      silent.connect(audioContext.destination);
      resumeAudio();
      lastSignal = performance.now();
      lastSound = -Infinity;
      micPhase = 'active';
      startListening();
      updateInput(0);
      listInputs(request);
      localText();
      document.querySelector('.dashboard-grid').scrollIntoView({ block: 'start' });
    } catch (error) {
      if (request !== micVersion) return;
      const message = error?.name === 'NotAllowedError'
        ? 'Mikrofonzugriff verweigert. Öffne im Browser die Website-Einstellungen, erlaube „Mikrofon“ und starte erneut.'
        : error?.name === 'NotFoundError' ? 'Kein Mikrofon gefunden. Schließe ein Mikrofon an und starte erneut.'
        : 'Das Mikrofon konnte nicht geöffnet werden. Prüfe das Eingabegerät und schließe andere Aufnahme-Apps.';
      stopListening(message);
    }
  }

  if (window.top !== window) {
    $('open-direct').href = location.href;
    $('open-direct').hidden = false;
  }
  $('resume-mic').addEventListener('click', resumeAudio);
  $('retry-local').addEventListener('click', localText);
  $('use-browser').addEventListener('click', useBrowserSpeech);
  $('mic-device').addEventListener('change', event => startMic(event.target.value));

  $('toggle-listening').addEventListener('click', () => stopListening());
  $('toggle-mic').addEventListener('click', () => {
    if (micPhase === 'off') startMic();
    else stopListening(micPhase === 'active' ? 'Mikrofon ausgeschaltet.' : 'Start abgebrochen.');
  });
  $('sim-speech').addEventListener('click', () => startExample('speech'));
  $('sim-alarm').addEventListener('click', () => startExample('alarm'));
  $('auto-demo').addEventListener('change', () => {
    if ($('auto-demo').checked) startListening();
    scheduleAuto();
  });
  $('dismiss-alarm').addEventListener('click', hideBanner);
  for (const input of settingsInputs) {
    input.addEventListener('change', () => {
      settings[input.dataset.setting] = input.checked;
      if (!settings.vibration && vibrating) {
        if (hardwareVibration) {
          try { navigator.vibrate(0); } catch { /* Optional browser feature. */ }
        }
        vibrating = false;
        hardwareVibration = false;
      }
      if (!settings.flash) flashing = false;
      storeSettings();
    });
  }
  $('duration-slider').addEventListener('input', event => {
    settings.alertDuration = Number(event.currentTarget.value);
    storeSettings();
  });
  $('sensitivity-slider').addEventListener('input', event => {
    settings.sensitivity = Number(event.currentTarget.value);
    aboveCount = 0;
    storeSettings();
  });
  const dialog = $('delete-dialog');
  $('delete-history').addEventListener('click', () => {
    dialog.returnValue = '';
    dialog.showModal();
  });
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'delete') return;
    events = [];
    recentConversations = [];
    $('previous-transcripts').replaceChildren();
    save(eventsKey, events);
    renderHistory();
  });
  window.addEventListener('hashchange', renderPage);
  window.addEventListener('pagehide', () => stopListening());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || micPhase === 'off') return;
    stopListening('Mikrofon im Hintergrund ausgeschaltet.');
  });

  renderPage();
  renderSettings();
  renderService();
  $('toggle-mic').disabled = false;
  $('loading-help').hidden = true;
})();
