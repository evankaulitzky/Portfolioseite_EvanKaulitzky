// Deutsche Sprachbefehle über die Web Speech API, erst nach Klick auf den Mikrofonknopf.
var voiceSession = null;
var voiceLanguage = 'de-DE';

function voiceRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition;
}

async function checkLocalSpeech(SR, session, onStatus) {
  var modern = typeof SR.available === 'function' && 'processLocally' in SR.prototype;
  var available = modern ? SR.available : SR.availableOnDevice;
  var install = modern ? SR.install : SR.installOnDevice;
  var options = modern ? { langs: [voiceLanguage], processLocally: true } : voiceLanguage;
  if (typeof available !== 'function') return false;
  try {
    var state = await available.call(SR, options);
    if (state === 'available') return true;
    if (voiceSession === session && (state === 'downloadable' || state === 'downloading') && typeof install === 'function') {
      onStatus('Lade deutsches Sprachpaket für die Offline-Erkennung …', true);
      return Boolean(await install.call(SR, options));
    }
  } catch (error) {
    return false;
  }
  return false;
}

async function startVoice(onStatus, onFeedback, online) {
  var SR = voiceRecognition();
  if (!SR) {
    onStatus('Dieser Browser unterstützt keine Spracherkennung. Öffne das Rezept in Chrome oder Edge.', false);
    return;
  }
  if (voiceSession) return;
  var session = { recognition: null, restart: null, online: online };
  voiceSession = session;
  onFeedback('');
  onStatus('Starte Spracherkennung auf Deutsch …', true);
  var local = !online && await checkLocalSpeech(SR, session, onStatus);
  if (voiceSession !== session) return;
  if (!online && !local) {
    voiceSession = null;
    onStatus('Deutsch ist offline in diesem Browser derzeit nicht verfügbar. Wähle „Online-Mikrofon einschalten“, um den Sprachdienst deines Browsers zu nutzen.', false);
    return;
  }
  if (!local && navigator.onLine === false) {
    voiceSession = null;
    onStatus('Die Online-Spracherkennung braucht eine Internetverbindung.', false);
    return;
  }
  try {
    createRecognition(SR, session, local, onStatus, onFeedback);
  } catch (error) {
    voiceSession = null;
    onStatus('Spracherkennung konnte nicht gestartet werden.', false);
  }
}

function createRecognition(SR, session, local, onStatus, onFeedback) {
  var recognition = new SR();
  var fired = new Set();
  var heardSound = false;
  var receivedText = false;
  var mode = local ? 'Deutsch · offline' : 'Deutsch · online';
  session.recognition = recognition;
  recognition.lang = voiceLanguage;
  // A pause ends each command. The session starts listening again automatically.
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;
  if (local) {
    if ('processLocally' in recognition) recognition.processLocally = true;
    else if ('mode' in recognition) recognition.mode = 'ondevice-only';
  }

  recognition.onaudiostart = function () {
    if (voiceSession === session) onStatus('Mikrofon aktiv · ' + mode + '. Sage „Weiter“, „Zurück“ oder „Timer stoppen“.', true);
  };
  recognition.onsoundstart = recognition.onspeechstart = function () {
    if (voiceSession === session) heardSound = true;
  };
  recognition.onresult = function (event) {
    if (voiceSession !== session) return;
    for (var i = event.resultIndex; i < event.results.length; i++) {
      var result = event.results[i];
      if (fired.has(i)) continue;
      var alternatives = Array.from(result, function (item) { return item.transcript.trim(); }).filter(Boolean);
      if (!alternatives.length) continue;
      receivedText = true;
      if (!result.isFinal) {
        onFeedback('Gehört: „' + alternatives[0] + '“ …');
        continue;
      }
      var command = alternatives.find(speechCommand);
      fired.add(i);
      var transcript = command || alternatives[0];
      onFeedback('Gehört: „' + transcript + '“' + (command ? '' : ' – kein Rezeptbefehl.'));
      if (command) target.dispatchEvent(new CustomEvent('onSpeech', { detail: { recognized: transcript, source: 'mic' } }));
    }
  };
  recognition.onnomatch = function () {
    if (voiceSession !== session || receivedText) return;
    receivedText = true;
    onFeedback('Sprache gehört, aber keinen Befehl erkannt. Sag „nächster Schritt“.');
  };
  recognition.onerror = function (event) {
    if (voiceSession !== session) return;
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    var message = {
      'not-allowed': 'Mikrofonzugriff verweigert. Prüfe die Freigabe in der Adressleiste.',
      'service-not-allowed': local
        ? 'Der Browser konnte das deutsche Sprachpaket nicht nutzen. Versuche es mit „Online-Mikrofon einschalten“.'
        : 'Der Browser hat den Online-Sprachdienst gesperrt. Öffne das Rezept direkt in Chrome oder Edge.',
      'network': 'Der Online-Sprachdienst ist nicht erreichbar. Prüfe die Internetverbindung oder versuche die Offline-Erkennung.',
      'audio-capture': 'Der Browser konnte kein Mikrofon öffnen.',
      'language-not-supported': 'Die Spracherkennung unterstützt Deutsch in diesem Modus nicht.',
      'language-unavailable': 'Das deutsche Sprachpaket ist nicht verfügbar.'
    }[event.error];
    voiceSession = null;
    onStatus(message || 'Spracherkennung fehlgeschlagen (' + event.error + ').', false);
  };
  recognition.onend = function () {
    if (voiceSession !== session) return;
    if (!receivedText && heardSound) {
      onFeedback('Ton erkannt. Sprich einen kurzen Befehl, zum Beispiel „Weiter“.');
    }
    session.restart = setTimeout(function () {
      if (voiceSession !== session) return;
      try {
        listen();
      } catch (error) {
        voiceSession = null;
        onStatus('Spracherkennung konnte nicht neu gestartet werden.', false);
      }
    }, receivedText ? 200 : 500);
  };

  function listen() {
    fired.clear();
    heardSound = false;
    receivedText = false;
    recognition.start();
  }
  onStatus('Starte das Mikrofon · ' + mode + ' …', true);
  listen();
}

function stopVoice(onStatus, onFeedback) {
  var session = voiceSession;
  voiceSession = null;
  if (session) {
    clearTimeout(session.restart);
    try {
      if (session.recognition) session.recognition.abort();
    } catch (error) {}
  }
  onFeedback('');
  onStatus('Spracherkennung aus.', false);
}
