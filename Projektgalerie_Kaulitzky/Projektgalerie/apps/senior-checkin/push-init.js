/**
 * Daily Care Assistant – Alarm-Ton (Demo-Version)
 * In der statischen Demo gibt es keinen Service Worker und keine Web-Push-
 * Registrierung. Alarm-Banner und Alarm-Ton funktionieren wie im Original.
 */
// ── Alarm-Ton (Web Audio API) ─────────────────────────────────────────────────
let _alarmInterval = null;
let _alarmSilenced = false; // Nutzer hat Ton stumm geschaltet (bis Alarm wirklich endet)
let _audioCtx = null;

function _getAudioCtx() {
  if (!_audioCtx || _audioCtx.state === 'closed') {
    _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (_audioCtx.state === 'suspended') _audioCtx.resume();
  return _audioCtx;
}

function _playBeepSequence() {
  try {
    const ctx = _getAudioCtx();
    const now = ctx.currentTime;
    // Kurze dreitönige Alarmsequenz: auf-auf-ab
    const tones = [
      { f: 880,  t: now + 0.00, d: 0.18 },
      { f: 1100, t: now + 0.22, d: 0.18 },
      { f: 880,  t: now + 0.44, d: 0.18 },
      { f: 1100, t: now + 0.66, d: 0.18 },
      { f: 1320, t: now + 0.88, d: 0.35 },
    ];
    for (const { f, t, d } of tones) {
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.45, t + 0.02);
      gain.gain.setValueAtTime(0.45, t + d - 0.02);
      gain.gain.linearRampToValueAtTime(0, t + d);
      osc.start(t);
      osc.stop(t + d + 0.05);
    }
  } catch(e) { /* AudioContext möglicherweise nicht verfügbar */ }
}

/** Startet wiederholenden Alarmton (alle 4 Sekunden) */
window.dcaStartAlarm = function(seniorName, kind) {
  if (_alarmSilenced) return; // Nutzer hat Ton stummgeschaltet – nicht neu starten
  if (_alarmInterval) return; // läuft bereits
  _playBeepSequence();
  _alarmInterval = setInterval(_playBeepSequence, 4000);
  _showAlarmBanner(seniorName, kind);
};

/** Stoppt den Alarmton vollständig (Alarm wurde vom Betreuer deaktiviert) */
window.dcaStopAlarm = function() {
  if (_alarmInterval) { clearInterval(_alarmInterval); _alarmInterval = null; }
  _alarmSilenced = false; // Silence-Flag zurücksetzen – nächster Alarm klingelt wieder
  _hideAlarmBanner();
};

/** Schaltet nur den Ton stumm, Alarm läuft weiter (Nutzer-Button "Ton stumm") */
window.dcaSilenceAlarm = function() {
  if (_alarmInterval) { clearInterval(_alarmInterval); _alarmInterval = null; }
  _alarmSilenced = true;  // Ton wird nicht neu gestartet bis Alarm endet
  _hideAlarmBanner();
};

function _showAlarmBanner(name, kind) {
  if (document.getElementById('dca-alarm-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'dca-alarm-banner';
  banner.setAttribute('role', 'alert');
  const isHelp = kind === 'help';
  banner.style.cssText = `
    position:fixed;top:var(--nav-height,62px);right:12px;z-index:10000;
    background:${isHelp ? '#b91c1c' : '#92400e'};color:#fff;
    max-width:calc(100vw - 24px);padding:10px 13px;border-radius:10px;
    display:flex;align-items:center;gap:10px;
    font-family:Inter,sans-serif;font-size:13px;font-weight:500;
    box-shadow:0 4px 20px rgba(0,0,0,.2);
  `;
  const msg  = isHelp
    ? `Demo-Alarm: ${name} meldet Hilfebedarf.`
    : `Demo-Alarm: ${name} hat noch nicht geantwortet.`;
  banner.innerHTML = `
    <span aria-hidden="true" style="font-size:19px;flex-shrink:0">!</span>
    <span class="dca-alarm-message" style="flex:1"></span>
    <button onclick="window.dcaSilenceAlarm()"
      style="background:rgba(255,255,255,.25);border:1.5px solid rgba(255,255,255,.5);color:#fff;
             border-radius:8px;padding:6px 14px;cursor:pointer;font-family:inherit;font-size:13px;flex-shrink:0">
      Ton stumm</button>
  `;
  banner.querySelector('.dca-alarm-message').textContent = msg;
  document.body.appendChild(banner);
}

function _hideAlarmBanner() {
  const b = document.getElementById('dca-alarm-banner');
  if (b) b.remove();
}

/** Demo: keine Push-Subscription vorhanden – nichts abzumelden */
window.dcaUnsubscribeBeforeLogout = async function() {};
