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
    $('source-label').textContent = micPhase === 'off' ? 'Simulation' : 'Live-Mikrofon';
    $('mic-state').textContent = {
      off: 'Aus', loading: 'Lädt …', pending: 'Wartet auf Freigabe', active: 'Aktiv',
    }[micPhase];
    $('toggle-mic').textContent = {
      off: 'Live-Text starten', loading: 'Start abbrechen', pending: 'Anfrage abbrechen', active: 'Mikrofon ausschalten',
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
    $('mic-status').textContent = message;
    $('mic-status').hidden = !message;
  }

  function stopTracks(stream) {
    stream?.getTracks().forEach(track => track.stop());
  }

  function stopMic(message) {
    micVersion += 1;
    micPhase = 'off';
    disconnectSpeech?.();
    disconnectSpeech = null;
    stopTracks(micStream);
    micStream = null;
    analyser = null;
    audioSamples = null;
    if (audioContext && audioContext.state !== 'closed') audioContext.close().catch(() => {});
    audioContext = null;
    micStatus(message);
    scheduleAuto();
  }

  async function startMic() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!navigator.mediaDevices?.getUserMedia || !Audio) {
      micStatus('Für das Mikrofon brauchst du HTTPS oder localhost und einen aktuellen Browser.');
      return;
    }
    stopListening();
    const request = micVersion;
    $('conversation-panel').scrollIntoView({ block: 'nearest' });
    micPhase = 'loading';
    showTranscript(null, 'Deutsches Sprachmodell wird geladen …');
    micStatus('Das erste Laden kann einige Sekunden dauern.');
    renderService();

    // Load the local decoder before opening the microphone so the first words are captured.
    let speech;
    let model;
    try {
      if (location.protocol !== 'file:' && window.AudioWorkletNode) {
        speech = await import('./speech.js');
        if (request !== micVersion) return;
        model = await speech.loadModel();
      }
    } catch { /* The level meter can also run on its own. */ }
    if (request !== micVersion) return;
    micPhase = 'pending';
    showTranscript(null, 'Bitte gib das Mikrofon im Browser frei.');
    micStatus('Warte auf die Mikrofonfreigabe im Browser.');
    renderService();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (request !== micVersion) {
        stopTracks(stream);
        return;
      }
      micStream = stream;
      const [track] = stream.getAudioTracks();
      if (!track || track.readyState === 'ended') throw new Error('No live audio track');
      track.addEventListener('ended', () => {
        if (request === micVersion) stopListening('Das Mikrofon wurde getrennt. Die Beispiele bleiben verfügbar.');
      }, { once: true });
      audioContext = new Audio();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioSamples = new Float32Array(analyser.fftSize);
      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);
      await audioContext.resume();
      if (request !== micVersion) return;
      micPhase = 'active';
      startListening();

      function speechUnavailable() {
        if (request !== micVersion) return;
        disconnectSpeech?.();
        disconnectSpeech = null;
        showTranscript(null, 'Live-Text nicht verfügbar. Nur die Pegelmessung ist aktiv.');
        micStatus(location.protocol === 'file:'
          ? 'Für Live-Text öffne „Projektgalerie starten.cmd“ oder einen lokalen Webserver.'
          : 'Spracherkennung nicht verfügbar. Prüfe, ob die Galerie vollständig entpackt ist und dein Browser lokalen Speicher erlaubt.');
      }

      if (!model) return speechUnavailable();
      try {
        const disconnect = await speech.connectSpeech(source, model, (text, final) => {
          if (request === micVersion) conversationResult(text, final, true);
        }, speechUnavailable);
        if (request !== micVersion) return disconnect();
        disconnectSpeech = disconnect;
        showTranscript(null, 'Sprich jetzt. Deine Worte erscheinen hier.');
        micStatus('Live-Text aktiv. Eine Sprechpause schließt den Satz ab.');
      } catch {
        speechUnavailable();
      }
    } catch (error) {
      if (request !== micVersion) return;
      const message = error?.name === 'NotAllowedError'
        ? 'Der Zugriff wurde verweigert. Die Beispiele funktionieren ohne Mikrofon.'
        : 'Das Mikrofon konnte nicht geöffnet werden. Die Beispiele bleiben verfügbar.';
      stopListening(message);
    }
  }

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
})();
