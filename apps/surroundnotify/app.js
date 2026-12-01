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
  ];
  const defaults = {
    vibration: true, flash: true, saveHistory: true, light: false,
    sensitivity: 100, alertColor: colors[0].value, alertDuration: 2000,
  };
  const pageIds = ['uebersicht', 'verlauf', 'einstellungen'];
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
  let bannerId = null;
  let example = null;
  let phraseIndex = 0;
  let autoIndex = 0;
  let aboveCount = 0;
  let quietCount = 0;
  let alarmActive = false;
  let lastLevel = 0;
  let lastConversation = '';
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
    $('service-label').textContent = listening ? 'Erkennung läuft' : 'Erkennung pausiert';
    $('toggle-listening').textContent = listening ? 'Erkennung stoppen' : 'Erkennung starten';
    $('toggle-listening').disabled = !listening && micPhase === 'pending';
    $('source-label').textContent = micPhase === 'active' ? 'Live-Mikrofon' : 'Simulation';
    $('mic-state').textContent = { off: 'Aus', pending: 'Wartet auf Freigabe', active: 'Aktiv' }[micPhase];
    $('toggle-mic').textContent = {
      off: 'Mikrofon verwenden', pending: 'Anfrage abbrechen', active: 'Mikrofon ausschalten',
    }[micPhase];
    $('auto-demo').disabled = micPhase !== 'off';
    $('transcript-type').textContent = example?.type === 'speech' ? 'Simulierte Live-Transkription' : 'Beispieltext';
  }

  function renderSettings() {
    for (const input of settingsInputs) input.checked = Boolean(settings[input.dataset.setting]);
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
      title.textContent = event.eventType === 'CONVERSATION' ? 'Beispielgespräch' : 'Lautes Geräusch';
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

  function record(eventType, transcript) {
    if (!settings.saveHistory) return;
    events.unshift({ id: nextId++, timestamp: Date.now(), transcript, eventType, confidence: 1 });
    save(eventsKey, events);
    if (!$('verlauf').hidden) renderHistory();
  }

  function setTranscript(text, final) {
    $('transcript').textContent = text || 'Starte ein Beispielgespräch, um die Transkription zu sehen.';
    $('transcript').classList.toggle('has-text', Boolean(text));
    $('transcript-type').textContent = final || !text ? 'Beispieltext' : 'Simulierte Live-Transkription';
    if (final && text) $('speech-status').textContent = 'Beispielgespräch erkannt: ' + text;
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

  function clearAlert() {
    clearTimeout(alertId);
    alertId = null;
    if (hardwareVibration) {
      try { navigator.vibrate(0); } catch { /* Vibration is optional. */ }
    }
    vibrating = false;
    hardwareVibration = false;
    flashing = false;
    $('signal-card').classList.remove('has-alert');
    renderFeedback();
  }

  function notify(eventType) {
    clearAlert();
    $('signal-card').classList.add('has-alert');
    vibrating = settings.vibration;
    flashing = settings.flash;
    if (vibrating && typeof navigator.vibrate === 'function') {
      try { hardwareVibration = navigator.vibrate(eventType === 'LOUD_SOUND' ? [150, 80, 150, 80, 150] : 200); }
      catch { /* The dashboard still shows the configured vibration. */ }
    }
    alertId = setTimeout(clearAlert, settings.alertDuration);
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
    clearAlert();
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
      setTranscript(transcript, complete);
      if (complete) {
        lastConversation = transcript;
        record('CONVERSATION', transcript);
        notify('CONVERSATION');
        example = null;
      }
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
    tickId = setInterval(tick, frameMs);
    scheduleAuto();
    renderService();
  }

  function stopListening() {
    clearInterval(tickId);
    tickId = null;
    example = null;
    stopMic();
    clearSignal();
    setTranscript(lastConversation, false);
    renderService();
  }

  function startExample(type) {
    if (micPhase !== 'off') stopMic();
    if (example?.type === 'speech') setTranscript(lastConversation, false);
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

  function stopMic(message = '') {
    const wasActive = micPhase !== 'off';
    micVersion += 1;
    micPhase = 'off';
    stopTracks(micStream);
    micStream = null;
    analyser = null;
    audioSamples = null;
    if (audioContext && audioContext.state !== 'closed') audioContext.close().catch(() => {});
    audioContext = null;
    if (wasActive) clearSignal();
    micStatus(message);
    scheduleAuto();
    renderService();
  }

  async function startMic() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!navigator.mediaDevices?.getUserMedia || !Audio) {
      micStatus('Dieser Browser bietet hier keinen Mikrofonzugriff. Die Beispiele bleiben verfügbar.');
      return;
    }
    example = null;
    setTranscript(lastConversation, false);
    clearSignal();
    const request = ++micVersion;
    micPhase = 'pending';
    micStatus('Warte auf die Mikrofonfreigabe im Browser.');
    scheduleAuto();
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
        if (request === micVersion) stopMic('Das Mikrofon wurde getrennt. Die Beispiele bleiben verfügbar.');
      }, { once: true });
      audioContext = new Audio();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioSamples = new Float32Array(analyser.fftSize);
      audioContext.createMediaStreamSource(stream).connect(analyser);
      await audioContext.resume();
      if (request !== micVersion) return;
      micPhase = 'active';
      micStatus('Aktiv. Der Audiopegel wird in diesem Tab verarbeitet.');
      startListening();
      renderService();
    } catch (error) {
      if (request !== micVersion) return;
      const message = error?.name === 'NotAllowedError'
        ? 'Der Zugriff wurde verweigert. Die Beispiele funktionieren ohne Mikrofon.'
        : 'Das Mikrofon konnte nicht geöffnet werden. Die Beispiele bleiben verfügbar.';
      stopMic(message);
    }
  }

  $('toggle-listening').addEventListener('click', () => {
    if (tickId !== null || micPhase === 'pending') stopListening();
    else startListening();
  });
  $('toggle-mic').addEventListener('click', () => {
    if (micPhase === 'off') startMic();
    else stopMic(micPhase === 'pending' ? 'Mikrofonanfrage abgebrochen.' : 'Mikrofon ausgeschaltet.');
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
    save(eventsKey, events);
    renderHistory();
  });
  window.addEventListener('hashchange', renderPage);
  window.addEventListener('pagehide', stopListening);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || micPhase === 'off') return;
    const message = micPhase === 'pending'
      ? 'Mikrofonanfrage im Hintergrund abgebrochen.'
      : 'Mikrofon im Hintergrund ausgeschaltet.';
    stopMic(message);
  });

  renderPage();
  renderSettings();
  renderService();
})();
