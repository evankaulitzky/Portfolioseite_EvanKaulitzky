/**
 * Daily Care Assistant – statisches Demo-Backend
 *
 * Ersetzt den Express-Server (server.js) vollständig im Browser:
 *  - fängt alle fetch()-Aufrufe auf /api/... ab
 *  - hält die "Datenbank" in localStorage (Fallback: sessionStorage → window.name → Speicher)
 *  - simuliert WhatsApp-Versand, Cron (Daily Check, Erinnerungen, Eskalation) und Alarme
 *  - alle Daten sind frei erfunden (Demo)
 *
 * Demo-Login: demo@example.com / demo   (Angehörige)
 *             ursula@example.com / demo (Bedürftige – Senioren-Chat)
 */
(function () {
  'use strict';

  var DB_KEY = 'dca-demo-db-v1';
  var SESSION_KEY = 'dca-demo-session-v1';
  var NAME_PREFIX = 'dca-demo:';

  // Demo-Zeitraffer (Original: 10 / 20 Minuten bzw. 1 Minute)
  var STEP1 = 3 * 60 * 1000;       // 2. Versuch + Familie informieren
  var STEP2 = 6 * 60 * 1000;       // Alarm an Familie
  var REM_STEP = 1 * 60 * 1000;    // Erinnerungs-Eskalation
  var REPEAT_ALARM = 60 * 1000;    // Wiederholungsalarm (Original: 30 s)
  var MAX_LOG = 400;

  // ── Robuster Speicher ────────────────────────────────────────────────────────
  var mem = {};
  function probe(s) { try { var k = '__dca_probe__'; s.setItem(k, '1'); s.removeItem(k); return true; } catch (e) { return false; } }
  var backend = null;
  try { if (window.localStorage && probe(window.localStorage)) backend = window.localStorage; } catch (e) {}
  if (!backend) { try { if (window.sessionStorage && probe(window.sessionStorage)) backend = window.sessionStorage; } catch (e) {} }

  // window.name überlebt Seitenwechsel im selben iframe → Fallback ohne Storage
  function readNameStore() {
    try { if (window.name && window.name.indexOf(NAME_PREFIX) === 0) return JSON.parse(window.name.slice(NAME_PREFIX.length)) || {}; } catch (e) {}
    return {};
  }
  if (!backend) mem = readNameStore();

  function sget(k) {
    if (backend) { try { return backend.getItem(k); } catch (e) {} }
    return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
  }
  function sset(k, v) {
    if (backend) { try { backend.setItem(k, v); return; } catch (e) {} }
    mem[k] = v;
    try { window.name = NAME_PREFIX + JSON.stringify(mem); } catch (e) {}
  }
  function sdel(k) {
    if (backend) { try { backend.removeItem(k); return; } catch (e) {} }
    delete mem[k];
    try { window.name = NAME_PREFIX + JSON.stringify(mem); } catch (e) {}
  }

  // ── Helfer ────────────────────────────────────────────────────────────────────
  function uid() { var s = ''; for (var i = 0; i < 16; i++) s += Math.floor(Math.random() * 16).toString(16); return s; }
  function genCode() { return String(Math.floor(100000 + Math.random() * 900000)); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function localDate(ts) { var d = new Date(ts == null ? Date.now() : ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function today() { return localDate(); }
  function dayStartOf(dateStr) { return new Date(dateStr + 'T00:00:00').getTime(); }
  function buildMessage(tpl, name) {
    return (tpl || 'Hallo {name}, ist heute alles in Ordnung? Bitte antworten Sie mit Ja oder Nein.').replace(/\{name\}/g, name);
  }
  function localHM(tz) {
    try { return new Date().toLocaleTimeString('de-DE', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }); }
    catch (e) { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // ── Seed (fiktive Daten) ─────────────────────────────────────────────────────
  function seed() {
    var now = Date.now();
    var t = today();
    var yStart = dayStartOf(t) - 86400000;
    function yAt(h, m) { return yStart + (h * 60 + m) * 60000; }

    var P = {
      julia: '+491700000001', max: '+491700000002', ursula: '+491510000001',
      heinz: '+491510000002', erika: '+491510000003', pending: '+491700000099'
    };
    var db = {
      seq: 0,
      users: [
        { id: 'u_julia', email: 'demo@example.com', password: 'demo', display_name: 'Julia', phone: P.julia, phone_verified: 1, email_verified: 1, date_of_birth: '1979-05-12', created_at: now - 40 * 86400000 },
        { id: 'u_max', email: 'max@example.com', password: 'demo', display_name: 'Max', phone: P.max, phone_verified: 1, email_verified: 1, date_of_birth: null, created_at: now - 35 * 86400000 },
        { id: 'u_ursula', email: 'ursula@example.com', password: 'demo', display_name: 'Ursula', phone: P.ursula, phone_verified: 1, email_verified: 1, date_of_birth: '1941-03-08', created_at: now - 30 * 86400000 }
      ],
      seniors: [
        { id: 's_ursula', owner_id: 'u_julia', name: 'Ursula', senior_phone: P.ursula, check_time: '08:00', timezone: 'Europe/Berlin', check_message: 'Guten Morgen {name}! Ist heute alles in Ordnung? Bitte antworten Sie mit Ja oder Nein.', active: 1, last_check_date: null, last_status: null, date_of_birth: '1941-03-08', created_at: now - 30 * 86400000 },
        { id: 's_heinz', owner_id: 'u_julia', name: 'Heinz', senior_phone: P.heinz, check_time: '09:30', timezone: 'Europe/Berlin', check_message: 'Hallo {name}, alles in Ordnung bei dir? Bitte mit Ja oder Nein antworten.', active: 1, last_check_date: null, last_status: null, date_of_birth: '1938-11-21', created_at: now - 28 * 86400000 },
        { id: 's_erika', owner_id: 'u_max', name: 'Erika', senior_phone: P.erika, check_time: '18:00', timezone: 'Europe/Vienna', check_message: null, active: 1, last_check_date: null, last_status: null, date_of_birth: '1945-07-02', created_at: now - 20 * 86400000 }
      ],
      co_caregivers: [
        { id: 'cc_max', senior_id: 's_ursula', phone: P.max, user_id: 'u_max', can_read: 1, can_edit: 1, notifications: 1, status: 'active', phone_verified: 1, phone_code: null, phone_code_exp: null, created_at: now - 25 * 86400000 },
        { id: 'cc_pending', senior_id: 's_ursula', phone: P.pending, user_id: null, can_read: 1, can_edit: 0, notifications: 1, status: 'active', phone_verified: 0, phone_code: '482913', phone_code_exp: now + 24 * 3600000, created_at: now - 3600000 },
        { id: 'cc_julia', senior_id: 's_erika', phone: P.julia, user_id: 'u_julia', can_read: 1, can_edit: 0, notifications: 1, status: 'active', phone_verified: 1, phone_code: null, phone_code_exp: null, created_at: now - 18 * 86400000 }
      ],
      pending_seniors: [],
      reminders: [
        { id: 'r_med', senior_id: 's_ursula', message: 'Bitte denken Sie an Ihre Medikamente, {name}.', send_time: '10:00', active: 1, last_sent_date: null, is_daily: 1, start_date: null, end_date: null, requires_interaction: 1 },
        { id: 'r_physio', senior_id: 's_ursula', message: '{name}, heute um 15 Uhr kommt die Physiotherapeutin.', send_time: '14:30', active: 1, last_sent_date: null, is_daily: 0, start_date: t, end_date: null, requires_interaction: 0 },
        { id: 'r_drink', senior_id: 's_heinz', message: 'Bitte ausreichend trinken, {name}! 💧', send_time: '11:00', active: 1, last_sent_date: null, is_daily: 1, start_date: null, end_date: null, requires_interaction: 1 }
      ],
      check_events: [],
      reminder_events: [],
      messages_log: [],
      meta: { lastRepeatAlarm: 0, seededAt: now }
    };

    function log(ts, direction, phone, body, kind, sid) {
      db.seq += 1;
      db.messages_log.push({ id: db.seq, ts: ts, direction: direction, phone: phone, body: body, senior_id: sid || null, kind: kind });
    }
    var S = {}; db.seniors.forEach(function (s) { S[s.id] = s; });

    // ── Gestern ──
    var y = localDate(yStart);
    // Ursula ok
    db.check_events.push({ id: uid(), senior_id: 's_ursula', sent_at: yAt(8, 0), status: 'ok', responded_at: yAt(8, 6), response: 'Ja' });
    log(yAt(8, 0), 'out', P.ursula, buildMessage(S.s_ursula.check_message, 'Ursula'), 'checkin', 's_ursula');
    log(yAt(8, 6), 'in', P.ursula, 'Ja', 'incoming', 's_ursula');
    // Heinz: keine Antwort → Eskalation → Alarm → quittiert
    db.check_events.push({ id: uid(), senior_id: 's_heinz', sent_at: yAt(9, 30), status: 'acknowledged', reminder_sent_at: yAt(9, 40), alert_sent_at: yAt(9, 50), responded_at: null, response: null });
    log(yAt(9, 30), 'out', P.heinz, buildMessage(S.s_heinz.check_message, 'Heinz'), 'checkin', 's_heinz');
    log(yAt(9, 40), 'out', P.heinz, 'Heinz, wir haben noch keine Antwort erhalten. Alles in Ordnung? Bitte antworten Sie mit Ja oder Nein.', 'reminder', 's_heinz');
    log(yAt(9, 40), 'out', P.julia, 'ℹ️ Heinz hat seit 10 Minuten nicht auf den Daily Check geantwortet.', 'info', 's_heinz');
    log(yAt(9, 50), 'out', P.julia, '🚨 Heinz hat trotz Erinnerung über 20 Minuten nicht geantwortet. Bitte sofort nachsehen!', 'alert', 's_heinz');
    log(yAt(10, 4), 'system', '', 'Alarm deaktiviert von Julia', 'alarm_ack', 's_heinz');
    log(yAt(10, 12), 'in', P.heinz, 'Entschuldigung, war beim Bäcker. Alles gut!', 'free_text', 's_heinz');
    log(yAt(10, 12), 'out', P.julia, '💬 Nachricht von Heinz: „Entschuldigung, war beim Bäcker. Alles gut!"', 'message', 's_heinz');
    log(yAt(10, 12), 'out', P.heinz, 'Ihre Nachricht wurde an die Familie weitergeleitet.', 'info', null);
    // Erika ok
    db.check_events.push({ id: uid(), senior_id: 's_erika', sent_at: yAt(18, 0), status: 'ok', responded_at: yAt(18, 2), response: 'Ja, alles gut' });
    log(yAt(18, 0), 'out', P.erika, buildMessage(null, 'Erika'), 'checkin', 's_erika');
    log(yAt(18, 2), 'in', P.erika, 'Ja, alles gut', 'incoming', 's_erika');
    S.s_erika.last_check_date = y; S.s_erika.last_status = 'ok';
    S.s_ursula.last_check_date = y; S.s_ursula.last_status = 'ok';
    S.s_heinz.last_check_date = y; S.s_heinz.last_status = 'ok';

    // ── Heute (nur wenn genug vom Tag vergangen ist) ──
    // Each event uses the configured time (check_time / send_time) and appears only once it is in the past.
    var ds = dayStartOf(t);
    var m = 60000;
    var base = ds + 8 * 3600000;
    if (now > base + 4 * m) {
      db.check_events.push({ id: uid(), senior_id: 's_ursula', sent_at: base, status: 'ok', responded_at: base + 4 * m, response: 'Ja, alles gut!' });
      log(base, 'out', P.ursula, buildMessage(S.s_ursula.check_message, 'Ursula'), 'checkin', 's_ursula');
      log(base + 4 * m, 'in', P.ursula, 'Ja, alles gut!', 'incoming', 's_ursula');
      S.s_ursula.last_check_date = t; S.s_ursula.last_status = 'ok';
    }

    var hb = ds + 9.5 * 3600000;
    if (now > hb + 13 * m) {
      db.check_events.push({ id: uid(), senior_id: 's_heinz', sent_at: hb, status: 'ok', reminder_sent_at: hb + 10 * m, responded_at: hb + 13 * m, response: 'Ja' });
      log(hb, 'out', P.heinz, buildMessage(S.s_heinz.check_message, 'Heinz'), 'checkin', 's_heinz');
      log(hb + 10 * m, 'out', P.heinz, 'Heinz, wir haben noch keine Antwort erhalten. Alles in Ordnung? Bitte antworten Sie mit Ja oder Nein.', 'reminder', 's_heinz');
      log(hb + 10 * m, 'out', P.julia, 'ℹ️ Heinz hat seit 10 Minuten nicht auf den Daily Check geantwortet.', 'info', 's_heinz');
      log(hb + 13 * m, 'in', P.heinz, 'Ja', 'incoming', 's_heinz');
      S.s_heinz.last_check_date = t; S.s_heinz.last_status = 'ok';
    }

    var rb = ds + 10 * 3600000;
    if (now > rb + 7 * m) {
      db.reminder_events.push({ id: uid(), reminder_id: 'r_med', senior_id: 's_ursula', sent_at: rb, status: 'done', responded_at: rb + 7 * m, response: 'Ja', reminded_1_at: null, alert_sent_at: null, next_escalation_at: null, requires_interaction: 1 });
      log(rb, 'out', P.ursula, 'Bitte denken Sie an Ihre Medikamente, Ursula.\n\nBitte antworten Sie mit *Ja* wenn erledigt oder *Nein* wenn noch nicht.', 'reminder', 's_ursula');
      log(rb + 7 * m, 'in', P.ursula, 'Ja', 'reminder_response', 's_ursula');
      log(rb + 7 * m, 'out', P.ursula, 'Danke! Schön, dass Sie sich darum gekümmert haben. 👍', 'info', 's_ursula');
      db.reminders[0].last_sent_date = t;
    }

    var fb = ds + 10.5 * 3600000;
    if (now > fb) {
      log(fb, 'senior', P.ursula, 'Ich gehe heute Nachmittag mit Inge spazieren 🌷', 'senior_message', 's_ursula');
      log(fb, 'out', P.julia, '💬 Nachricht von Ursula:\nIch gehe heute Nachmittag mit Inge spazieren 🌷', 'free_text', 's_ursula');
      log(fb, 'out', P.max, '💬 Nachricht von Ursula:\nIch gehe heute Nachmittag mit Inge spazieren 🌷', 'free_text', 's_ursula');
    }

    var drb = ds + 11 * 3600000;
    if (now > drb + 5 * m) {
      db.reminder_events.push({ id: uid(), reminder_id: 'r_drink', senior_id: 's_heinz', sent_at: drb, status: 'done', responded_at: drb + 5 * m, response: 'Ja', reminded_1_at: null, alert_sent_at: null, next_escalation_at: null, requires_interaction: 1 });
      log(drb, 'out', P.heinz, 'Bitte ausreichend trinken, Heinz! 💧\n\nBitte antworten Sie mit *Ja* wenn erledigt oder *Nein* wenn noch nicht.', 'reminder', 's_heinz');
      log(drb + 5 * m, 'in', P.heinz, 'Ja', 'reminder_response', 's_heinz');
      log(drb + 5 * m, 'out', P.heinz, 'Danke! Schön, dass Sie sich darum gekümmert haben. 👍', 'info', 's_heinz');
      db.reminders[2].last_sent_date = t;
    }

    var pb = ds + 14.5 * 3600000;
    if (now > pb) {
      db.reminder_events.push({ id: uid(), reminder_id: 'r_physio', senior_id: 's_ursula', sent_at: pb, status: 'done', responded_at: null, response: null, reminded_1_at: null, alert_sent_at: null, next_escalation_at: null, requires_interaction: 0 });
      log(pb, 'out', P.ursula, 'Ursula, heute um 15 Uhr kommt die Physiotherapeutin.', 'reminder', 's_ursula');
      db.reminders[1].last_sent_date = t;
    }
    // Verifizierungscode für die ausstehende Mitberechtigte
    log(now - 3600000, 'out', P.pending, 'Julia hat Sie als Mitberechtigte/r für Daily Care Assistant hinzugefügt.\n\nIhr Bestätigungscode: *482913*\n\nBitte antworten Sie mit diesem Code um Ihre Nummer zu bestätigen.', 'verification', null);
    return db;
  }

  function load() {
    var raw = sget(DB_KEY);
    if (raw) { try { var d = JSON.parse(raw); if (d && d.users) return d; } catch (e) {} }
    var s = seed(); save(s); return s;
  }
  function save(db) {
    if (db.messages_log.length > MAX_LOG) db.messages_log = db.messages_log.slice(-MAX_LOG);
    sset(DB_KEY, JSON.stringify(db));
  }
  function getSession() { return sget(SESSION_KEY) || null; }
  function setSession(uidv) { if (uidv) sset(SESSION_KEY, uidv); else sdel(SESSION_KEY); }

  // ── Domänenlogik (aus server.js nachgebaut) ──────────────────────────────────
  function byId(arr, id) { for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i]; return null; }
  function find(arr, fn) { for (var i = 0; i < arr.length; i++) if (fn(arr[i])) return arr[i]; return null; }
  function userByPhone(db, p) { return find(db.users, function (u) { return u.phone === p; }); }
  function seniorByPhone(db, p) { return find(db.seniors, function (s) { return s.senior_phone === p; }); }
  function remById(db, id) { return byId(db.reminders, id); }

  function logMsg(db, direction, phone, body, kind, sid) {
    db.seq = (db.seq || 0) + 1;
    var m = { id: db.seq, ts: Date.now(), direction: direction, phone: phone, body: body, senior_id: sid || null, kind: kind };
    db.messages_log.push(m);
    return m;
  }
  function sendWhatsApp(db, phone, body, kind, sid) { logMsg(db, 'out', phone, body, kind || 'outgoing', sid); }

  function notifyFamily(db, senior, body, kind) {
    var owner = byId(db.users, senior.owner_id);
    if (owner && owner.phone) sendWhatsApp(db, owner.phone, body, kind, senior.id);
    db.co_caregivers.forEach(function (c) {
      if (c.senior_id === senior.id && c.notifications && c.status === 'active') sendWhatsApp(db, c.phone, body, kind, senior.id);
    });
  }
  function phoneInUse(db, phone, exU, exS) {
    var u = userByPhone(db, phone); if (u && u.id !== exU) return true;
    var s = seniorByPhone(db, phone); if (s && s.id !== exS) return true;
    return false;
  }
  function accessCheck(db, userId, seniorId, needEdit) {
    var senior = byId(db.seniors, seniorId);
    if (!senior) return null;
    if (senior.owner_id === userId) return { senior: senior, role: 'owner' };
    var co = find(db.co_caregivers, function (c) { return c.senior_id === seniorId && c.user_id === userId && c.status === 'active'; });
    if (!co || !co.can_read) return null;
    if (needEdit && !co.can_edit) return null;
    return { senior: senior, role: 'co', co: co };
  }
  function openEventOf(db, sid) {
    var list = db.check_events.filter(function (e) { return e.senior_id === sid && ['waiting', 'reminded', 'reminded2'].indexOf(e.status) >= 0; });
    list.sort(function (a, b) { return b.sent_at - a.sent_at; });
    return list[0] || null;
  }
  function openRemindersOf(db, sid, onlyInteraction) {
    var list = db.reminder_events.filter(function (r) {
      return r.senior_id === sid && ['done', 'alarm', 'acknowledged'].indexOf(r.status) < 0 && (!onlyInteraction || r.requires_interaction === 1);
    });
    list.sort(function (a, b) { return b.sent_at - a.sent_at; });
    return list;
  }
  function withRemMsg(db, re) { var r = remById(db, re.reminder_id); var o = clone(re); o.rem_message = r ? r.message : ''; return o; }

  function checkInConflict(db, senior) {
    if (['help', 'no_response'].indexOf(senior.last_status) >= 0) return 'Deaktivieren Sie zuerst den offenen Demo-Alarm.';
    if (openEventOf(db, senior.id)) return 'Für diese Person läuft bereits ein Check-in.';
    return null;
  }

  function triggerCheckIn(db, senior) {
    var body = buildMessage(senior.check_message, senior.name);
    db.check_events.push({ id: uid(), senior_id: senior.id, sent_at: Date.now(), status: 'waiting', responded_at: null, response: null, reminder_sent_at: null, reminder2_sent_at: null, alert_sent_at: null });
    sendWhatsApp(db, senior.senior_phone, body, 'checkin', senior.id);
    senior.last_check_date = today(); senior.last_status = 'waiting';
  }
  function sendReminder(db, r, senior) {
    if (openRemindersOf(db, senior.id, false).some(function (event) { return event.reminder_id === r.id; })) return false;
    var now = Date.now();
    var reqInt = r.requires_interaction !== 0;
    var msg = buildMessage(r.message, senior.name) + (reqInt ? '\n\nBitte antworten Sie mit *Ja* wenn erledigt oder *Nein* wenn noch nicht.' : '');
    sendWhatsApp(db, senior.senior_phone, msg, 'reminder', senior.id);
    db.reminder_events.push({ id: uid(), reminder_id: r.id, senior_id: senior.id, sent_at: now, status: reqInt ? 'waiting' : 'done', responded_at: null, response: null, reminded_1_at: null, alert_sent_at: null, next_escalation_at: reqInt ? now + REM_STEP : null, requires_interaction: reqInt ? 1 : 0 });
    return true;
  }

  // ── "Cron" (läuft in jeder geöffneten Seite alle 5 s) ────────────────────────
  function tick() {
    var db = load();
    var now = Date.now();
    var t = today();
    var changed = false;

    db.seniors.forEach(function (s) {
      if (!s.active) return;
      var hm = localHM(s.timezone);
      if (hm === s.check_time && s.last_check_date !== t && !checkInConflict(db, s)) { triggerCheckIn(db, s); changed = true; }
      db.reminders.forEach(function (r) {
        if (r.senior_id !== s.id || !r.active) return;
        if (r.is_daily === 0) { if (!r.start_date || r.start_date !== t) return; }
        else { if (r.start_date && t < r.start_date) return; if (r.end_date && t > r.end_date) return; }
        if (hm === r.send_time && r.last_sent_date !== t) { sendReminder(db, r, s); r.last_sent_date = t; changed = true; }
      });
    });

    db.check_events.forEach(function (e) {
      var s = byId(db.seniors, e.senior_id); if (!s) return;
      if (e.status === 'waiting' && !e.reminder_sent_at && now - e.sent_at >= STEP1) {
        sendWhatsApp(db, s.senior_phone, s.name + ', wir haben noch keine Antwort erhalten. Alles in Ordnung? Bitte antworten Sie mit Ja oder Nein.', 'reminder', s.id);
        notifyFamily(db, s, 'ℹ️ ' + s.name + ' hat seit 10 Minuten nicht auf den Daily Check geantwortet.', 'info');
        e.status = 'reminded'; e.reminder_sent_at = now; s.last_status = 'reminded'; changed = true;
      }
      if (e.status === 'reminded' && !e.alert_sent_at && now - e.sent_at >= STEP2) {
        notifyFamily(db, s, '🚨 ' + s.name + ' hat trotz Erinnerung über 20 Minuten nicht geantwortet. Bitte sofort nachsehen!', 'alert');
        e.status = 'no_response'; e.alert_sent_at = now; s.last_status = 'no_response'; changed = true;
      }
    });

    db.reminder_events.forEach(function (re) {
      if (['done', 'alarm', 'acknowledged'].indexOf(re.status) >= 0 || !re.next_escalation_at || re.next_escalation_at > now) return;
      var s = byId(db.seniors, re.senior_id); if (!s) return;
      var r = remById(db, re.reminder_id); var rm = r ? r.message : '';
      if (!re.reminded_1_at) {
        sendWhatsApp(db, s.senior_phone, 'Erinnerung: ' + rm + '\n\nBitte antworten Sie mit *Ja* wenn erledigt oder *Nein* wenn noch nicht.', 'reminder', s.id);
        re.status = 'reminded_1'; re.reminded_1_at = now; re.next_escalation_at = now + REM_STEP;
      } else {
        notifyFamily(db, s, '🚨 ' + s.name + ' hat eine Erinnerung nicht erledigt: „' + rm + '". Bitte nachsehen!', 'alert');
        sendWhatsApp(db, s.senior_phone, 'Die Familie wurde informiert, da Sie auf die Erinnerung nicht reagiert haben. Bitte kümmern Sie sich darum!', 'info', s.id);
        re.status = 'alarm'; re.alert_sent_at = now; re.next_escalation_at = null; s.last_status = 'no_response';
      }
      changed = true;
    });

    // Wiederholungsalarm: erst wenn die letzte Alarm-Nachricht älter als REPEAT_ALARM ist
    db.seniors.forEach(function (s) {
      if (!s.active || (s.last_status !== 'help' && s.last_status !== 'no_response')) return;
      var lastAlert = 0;
      db.messages_log.forEach(function (m) { if (m.senior_id === s.id && m.kind === 'alert' && m.ts > lastAlert) lastAlert = m.ts; });
      if (now - lastAlert < REPEAT_ALARM) return;
      notifyFamily(db, s, s.last_status === 'help'
        ? '🆘 ALARM AKTIV: ' + s.name + ' hat Hilfe angefordert! Bitte sofort kontaktieren!'
        : '🆘 ALARM AKTIV: ' + s.name + ' hat nicht reagiert! Bitte nachsehen!', 'alert');
      changed = true;
    });
    if (changed) save(db);
  }

  // ── WhatsApp-Webhook (eingehende Nachricht) ──────────────────────────────────
  function webhook(db, from, body) {
    var logEntry = logMsg(db, 'in', from, body, 'incoming', null);
    var pendingCc = find(db.co_caregivers, function (c) { return c.phone === from && !c.phone_verified && c.phone_code === body.trim() && c.phone_code_exp > Date.now(); });
    if (pendingCc) {
      pendingCc.phone_verified = 1; pendingCc.phone_code = null; pendingCc.phone_code_exp = null;
      var u = find(db.users, function (x) { return x.phone === from && x.phone_verified; });
      if (u) pendingCc.user_id = u.id;
      var sn = byId(db.seniors, pendingCc.senior_id);
      sendWhatsApp(db, from, '✅ Ihre Nummer wurde bestätigt! Sie sind jetzt als Mitberechtigte/r für ' + (sn ? sn.name : '') + ' eingetragen und werden bei Bedarf automatisch benachrichtigt.', 'verification');
      return { ok: true, verified: 'co_caregiver' };
    }
    var senior = seniorByPhone(db, from);
    if (!senior) return { ok: true };
    logEntry.senior_id = senior.id;
    var ev = openEventOf(db, senior.id);
    var openRem = openRemindersOf(db, senior.id, false)[0] || null;
    var n = body.trim().toLowerCase();
    var isYes = /^(?:(?:ja|yes|ok|alles gut)(?=$|[\s\p{P}])|[jy][.!?]*$|👍)/u.test(n);
    var isNein = /^(?:(?:nein|no)(?=$|[\s\p{P}])|n[.!?]*$)/u.test(n);
    var isHilfe = /^(?:(?:hilfe|help|sos|notfall)(?=$|[\s\p{P}])|🆘)/u.test(n);
    var t = today();
    if (isHilfe) {
      logEntry.kind = 'hilfe';
      if (ev) { ev.status = 'help'; ev.responded_at = Date.now(); ev.response = body; }
      senior.last_status = 'help'; senior.last_check_date = t;
      notifyFamily(db, senior, '🆘 HILFERUF: ' + senior.name + ' ruft um Hilfe! Bitte sofort kontaktieren.', 'alert');
      sendWhatsApp(db, from, 'Ihr Hilferuf wurde sofort an die Familie weitergeleitet. Hilfe ist unterwegs!', 'info');
    } else if (ev && isYes) {
      ev.status = 'ok'; ev.responded_at = Date.now(); ev.response = body;
      senior.last_status = 'ok'; senior.last_check_date = t;
    } else if (ev && isNein) {
      ev.status = 'help'; ev.responded_at = Date.now(); ev.response = body;
      senior.last_status = 'help'; senior.last_check_date = t;
      notifyFamily(db, senior, '🚨 ALARM: ' + senior.name + ' hat mit „' + body + '" geantwortet. Bitte sofort kontaktieren!', 'alert');
    } else if (openRem && (isYes || isNein)) {
      logEntry.kind = 'reminder_response';
      openRem.responded_at = Date.now(); openRem.response = body;
      if (isYes) {
        openRem.status = 'done'; openRem.next_escalation_at = null;
        sendWhatsApp(db, from, 'Danke! Schön, dass Sie sich darum gekümmert haben. 👍', 'info', senior.id);
      } else {
        openRem.next_escalation_at = Date.now() + REM_STEP;
        sendWhatsApp(db, from, 'Kein Problem, wir erinnern Sie nochmals daran. ⏰', 'info', senior.id);
      }
    } else {
      logEntry.kind = 'free_text';
      notifyFamily(db, senior, '💬 Nachricht von ' + senior.name + ': „' + body + '"', 'message');
      sendWhatsApp(db, from, 'Ihre Nachricht wurde an die Familie weitergeleitet.', 'info');
    }
    return { ok: true };
  }

  // ── Routen ──────────────────────────────────────────────────────────────────
  var routes = [];
  function route(method, pattern, auth, fn) {
    var keys = [];
    var re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, function (_, k) { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ method: method, re: re, keys: keys, auth: auth, fn: fn });
  }
  function R(status, data) { return { status: status, data: data }; }
  function err(status, msg, extra) { var d = { error: msg }; if (extra) for (var k in extra) d[k] = extra[k]; return R(status, d); }

  // AUTH
  route('POST', '/api/auth/register', false, function (c) {
    var b = c.body, db = c.db;
    if (!b.email || !b.password || !b.phone) return err(400, 'E-Mail, Passwort und Telefon sind Pflichtfelder');
    if (b.password.length < 8) return err(400, 'Passwort muss mindestens 8 Zeichen haben');
    var phone = String(b.phone).trim(), email = String(b.email).toLowerCase();
    if (userByPhone(db, phone)) return err(409, 'Diese Telefonnummer ist bereits registriert');
    if (find(db.users, function (u) { return u.email === email; })) return err(409, 'Diese E-Mail ist bereits registriert');
    var id = uid(), ec = genCode(), pc = genCode(), now = Date.now();
    db.users.push({ id: id, email: email, password: b.password, display_name: b.displayName || email.split('@')[0], phone: phone, phone_verified: 0, email_verified: 0, email_code: ec, email_code_exp: now + 600000, phone_code: pc, phone_code_exp: now + 600000, date_of_birth: null, created_at: now });
    sendWhatsApp(db, phone, 'Ihr Daily Care Bestätigungscode: ' + pc, 'verification');
    return R(200, { userId: id, demoEmailCode: ec, demoPhoneCode: pc });
  });
  route('POST', '/api/auth/verify-email', false, function (c) {
    var u = byId(c.db.users, c.body.userId);
    if (!u) return err(404, 'Benutzer nicht gefunden');
    if (u.email_verified) return R(200, { ok: true, alreadyVerified: true });
    if (Date.now() > u.email_code_exp) return err(400, 'Code abgelaufen – bitte erneut anfordern');
    if (u.email_code !== String(c.body.code).trim()) return err(400, 'Falscher Code');
    u.email_verified = 1; u.email_code = null; u.email_code_exp = null;
    return R(200, { ok: true });
  });
  route('POST', '/api/auth/verify-phone', false, function (c) {
    var db = c.db, u = byId(db.users, c.body.userId);
    if (!u) return err(404, 'Benutzer nicht gefunden');
    if (u.phone_verified) return R(200, { ok: true, alreadyVerified: true });
    if (Date.now() > u.phone_code_exp) return err(400, 'Code abgelaufen');
    if (u.phone_code !== String(c.body.code).trim()) return err(400, 'Falscher Code');
    u.phone_verified = 1; u.phone_code = null; u.phone_code_exp = null;
    db.co_caregivers.forEach(function (cc) { if (cc.phone === u.phone && !cc.user_id && cc.status === 'active') cc.user_id = u.id; });
    db.seniors.forEach(function (s) { if (s.senior_phone === u.phone) s.name = u.display_name; });
    c.setSession(u.id);
    return R(200, { ok: true, email: u.email, displayName: u.display_name });
  });
  route('POST', '/api/auth/resend', false, function (c) {
    var u = byId(c.db.users, c.body.userId);
    if (!u) return err(404, 'Nicht gefunden');
    var code = genCode(), exp = Date.now() + 600000;
    if (c.body.type === 'email') { u.email_code = code; u.email_code_exp = exp; }
    else { u.phone_code = code; u.phone_code_exp = exp; sendWhatsApp(c.db, u.phone, 'Ihr neuer Daily Care Code: ' + code, 'verification'); }
    return R(200, { demoCode: code });
  });
  route('POST', '/api/auth/login', false, function (c) {
    var b = c.body;
    if (!b.email || !b.password) return err(400, 'E-Mail und Passwort erforderlich');
    var email = String(b.email).toLowerCase().trim();
    var u = find(c.db.users, function (x) { return x.email === email; });
    if (!u || u.password !== b.password) return err(401, 'E-Mail oder Passwort falsch');
    if (!u.email_verified || !u.phone_verified) return err(403, 'Konto noch nicht vollständig verifiziert', { userId: u.id, needEmail: !u.email_verified, needPhone: !u.phone_verified });
    c.setSession(u.id);
    return R(200, { ok: true, displayName: u.display_name, email: u.email });
  });
  route('POST', '/api/demo/session', false, function (c) {
    var role = c.body.role;
    var id = role === 'family' ? 'u_julia' : (role === 'senior' ? 'u_ursula' : null);
    if (!id) return err(400, 'Unbekannte Demo-Ansicht.');
    var user = byId(c.db.users, id);
    if (!user || (role === 'senior' && !seniorByPhone(c.db, user.phone))) {
      return err(404, 'Das Demo-Profil fehlt. Stellen Sie es mit den Beispieldaten wieder her.');
    }
    c.setSession(user.id);
    return R(200, { ok: true });
  });
  route('POST', '/api/auth/logout', false, function (c) { c.setSession(null); return R(200, { ok: true }); });
  route('POST', '/api/auth/forgot-password', false, function (c) {
    var email = String(c.body.email || '').toLowerCase().trim();
    if (!email) return err(400, 'E-Mail erforderlich');
    var u = find(c.db.users, function (x) { return x.email === email; });
    if (!u) return R(200, { ok: true });
    var token = uid() + uid();
    u.pw_reset_token = token; u.pw_reset_exp = Date.now() + 3600000;
    return R(200, { ok: true, demoToken: token, demoUrl: 'reset-password.html?token=' + token });
  });
  route('POST', '/api/auth/reset-password', false, function (c) {
    var b = c.body;
    if (!b.token || !b.password) return err(400, 'Fehlende Felder');
    if (b.password.length < 8) return err(400, 'Passwort muss mindestens 8 Zeichen haben');
    var u = find(c.db.users, function (x) { return x.pw_reset_token === b.token && x.pw_reset_exp > Date.now(); });
    if (!u) return err(400, 'Link ungültig oder abgelaufen');
    u.password = b.password; u.pw_reset_token = null; u.pw_reset_exp = null;
    return R(200, { ok: true });
  });
  route('GET', '/api/auth/me', false, function (c) {
    var u = c.userId && byId(c.db.users, c.userId);
    if (!u) return err(401, 'Nicht angemeldet');
    var s = u.phone ? seniorByPhone(c.db, u.phone) : null;
    return R(200, { id: u.id, email: u.email, display_name: u.display_name, phone: u.phone, phone_verified: u.phone_verified, email_verified: u.email_verified, date_of_birth: u.date_of_birth || null, seniorId: s ? s.id : null, seniorName: s ? s.name : null });
  });

  // SENIOR-CHAT
  function meSenior(c) { var u = byId(c.db.users, c.userId); return u && u.phone ? seniorByPhone(c.db, u.phone) : null; }
  route('GET', '/api/senior/me', true, function (c) {
    var db = c.db, s = meSenior(c);
    if (!s) return err(404, 'Kein Senior-Profil');
    var msgs = db.messages_log.filter(function (m) { return m.phone === s.senior_phone || (m.senior_id === s.id && m.kind === 'senior_message'); })
      .sort(function (a, b) { return a.ts - b.ts; }).slice(0, 100);
    var ev = openEventOf(db, s.id);
    var rems = openRemindersOf(db, s.id, true).slice(0, 5).map(function (r) { return withRemMsg(db, r); });
    return R(200, { senior: s, messages: msgs, pendingCheck: ev || null, pendingReminders: rems });
  });
  route('POST', '/api/senior/me/reply', true, function (c) {
    var db = c.db, s = meSenior(c);
    if (!s) return err(404, 'Kein Senior-Profil');
    var answer = c.body.answer, eventId = c.body.eventId, reminderId = c.body.reminderId, t = today(), now = Date.now();
    if (answer === 'hilfe') {
      var pending = openEventOf(db, s.id);
      if (pending) { pending.status = 'help'; pending.responded_at = now; pending.response = 'Hilfe (App)'; }
      s.last_status = 'help'; s.last_check_date = t;
      notifyFamily(db, s, '🆘 HILFERUF: ' + s.name + ' ruft um Hilfe! (über App gesendet)', 'alert');
      logMsg(db, 'senior', s.senior_phone, 'Hilfe', 'hilfe', s.id);
      return R(200, { ok: true });
    }
    if (reminderId) {
      var re = byId(db.reminder_events, reminderId);
      if (!re || re.senior_id !== s.id) return err(404, 'Erinnerung nicht gefunden');
      re.responded_at = now;
      if (answer === 'yes') { re.status = 'done'; re.response = 'Ja (App)'; re.next_escalation_at = null; }
      else { re.response = 'Nein (App)'; re.next_escalation_at = now + REM_STEP; }
      logMsg(db, 'senior', s.senior_phone, answer === 'yes' ? 'Ja' : 'Nein', 'reminder_response', s.id);
      return R(200, { ok: true });
    }
    if (eventId) {
      var ev = byId(db.check_events, eventId);
      if (!ev || ev.senior_id !== s.id) return err(404, 'Event nicht gefunden');
      ev.responded_at = now;
      if (answer === 'yes') { ev.status = 'ok'; ev.response = 'Ja (App)'; s.last_status = 'ok'; s.last_check_date = t; }
      else {
        ev.status = 'help'; ev.response = 'Nein (App)'; s.last_status = 'help'; s.last_check_date = t;
        notifyFamily(db, s, '🚨 ' + s.name + ' hat via App mit „Nein" geantwortet. Bitte kontaktieren!', 'alert');
      }
      logMsg(db, 'senior', s.senior_phone, answer === 'yes' ? 'Ja' : 'Nein', 'incoming', s.id);
      return R(200, { ok: true });
    }
    if (answer === 'yes') {
      if (s.last_status === 'help') return err(403, 'Ein Hilfe-Alarm kann nur vom Betreuer deaktiviert werden.');
      s.last_status = 'ok'; s.last_check_date = t;
      logMsg(db, 'senior', s.senior_phone, 'Ja, alles gut', 'senior_message', s.id);
      return R(200, { ok: true });
    }
    if (answer === 'no') {
      s.last_status = 'help'; s.last_check_date = t;
      notifyFamily(db, s, '🚨 ' + s.name + ' hat via App signalisiert, dass es ihr/ihm nicht gut geht. Bitte kontaktieren!', 'alert');
      logMsg(db, 'senior', s.senior_phone, 'Nein', 'senior_message', s.id);
      return R(200, { ok: true });
    }
    return err(400, 'Ungültige Antwort');
  });
  route('POST', '/api/senior/me/message', true, function (c) {
    var s = meSenior(c);
    if (!s) return err(404, 'Kein Senior-Profil');
    var body = String(c.body.body || '').trim();
    if (!body) return err(400, 'Nachricht darf nicht leer sein');
    logMsg(c.db, 'senior', s.senior_phone, body, 'senior_message', s.id);
    notifyFamily(c.db, s, '💬 Nachricht von ' + s.name + ':\n' + body, 'free_text');
    return R(200, { ok: true });
  });

  // KONTO
  route('PATCH', '/api/auth/settings', true, function (c) {
    var u = byId(c.db.users, c.userId), b = c.body, any = false;
    if (b.dateOfBirth !== undefined) { u.date_of_birth = b.dateOfBirth || null; any = true; }
    if (b.displayName !== undefined) { u.display_name = b.displayName || null; any = true; }
    if (!any) return err(400, 'Keine Felder angegeben');
    if (u.phone) c.db.seniors.forEach(function (s) {
      if (s.senior_phone !== u.phone) return;
      if (b.dateOfBirth !== undefined) s.date_of_birth = b.dateOfBirth || null;
      if (b.displayName !== undefined) s.name = b.displayName || s.name;
    });
    return R(200, { ok: true });
  });
  route('POST', '/api/auth/change-password', true, function (c) {
    var p = c.body.password;
    if (!p || p.length < 8) return err(400, 'Passwort muss mindestens 8 Zeichen haben');
    byId(c.db.users, c.userId).password = p;
    return R(200, { ok: true });
  });
  route('POST', '/api/auth/change-phone/initiate', true, function (c) {
    var np = c.body.newPhone;
    if (!np) return err(400, 'Neue Telefonnummer erforderlich');
    var x = userByPhone(c.db, np);
    if (x && x.id !== c.userId) return err(409, 'Diese Nummer ist bereits als Konto registriert');
    if (seniorByPhone(c.db, np)) return err(409, 'Diese Nummer ist bereits als Bedürftige/r registriert');
    var u = byId(c.db.users, c.userId), code = genCode();
    u.phone_change_code = code; u.phone_change_new = np; u.phone_change_exp = Date.now() + 600000;
    sendWhatsApp(c.db, np, 'Ihr Daily Care Bestätigungscode: ' + code, 'verification');
    return R(200, { ok: true, demoCode: code });
  });
  route('POST', '/api/auth/change-phone/verify', true, function (c) {
    var u = byId(c.db.users, c.userId);
    if (!u.phone_change_code || Date.now() > u.phone_change_exp) return err(400, 'Code abgelaufen – bitte erneut anfordern');
    if (u.phone_change_code !== String(c.body.code).trim()) return err(400, 'Falscher Code');
    var x = userByPhone(c.db, u.phone_change_new);
    if (x && x.id !== u.id) return err(409, 'Diese Nummer ist bereits vergeben');
    u.phone = u.phone_change_new; u.phone_change_code = null; u.phone_change_new = null; u.phone_change_exp = null;
    return R(200, { ok: true, newPhone: u.phone });
  });
  route('DELETE', '/api/auth/account', true, function (c) {
    var db = c.db, u = byId(db.users, c.userId);
    if (!c.body.password) return err(400, 'Passwort erforderlich');
    if (u.password !== c.body.password) return err(401, 'Falsches Passwort');
    var ids = db.seniors.filter(function (s) { return s.owner_id === u.id || (u.phone && s.senior_phone === u.phone); }).map(function (s) { return s.id; });
    removeSeniors(db, ids);
    if (u.phone) db.messages_log = db.messages_log.filter(function (m) { return m.phone !== u.phone; });
    db.co_caregivers = db.co_caregivers.filter(function (cc) { return cc.user_id !== u.id; });
    db.users = db.users.filter(function (x) { return x.id !== u.id; });
    c.setSession(null);
    return R(200, { ok: true });
  });
  function removeSeniors(db, ids) {
    if (!ids.length) return;
    function keep(x) { return ids.indexOf(x.senior_id) < 0; }
    db.reminder_events = db.reminder_events.filter(keep);
    db.check_events = db.check_events.filter(keep);
    db.reminders = db.reminders.filter(keep);
    db.messages_log = db.messages_log.filter(function (m) { return !m.senior_id || ids.indexOf(m.senior_id) < 0; });
    db.co_caregivers = db.co_caregivers.filter(keep);
    db.seniors = db.seniors.filter(function (s) { return ids.indexOf(s.id) < 0; });
  }

  route('GET', '/api/check-phone', true, function (c) {
    var phone = c.query.get('phone');
    if (!phone) return err(400, 'phone erforderlich');
    var u = find(c.db.users, function (x) { return x.phone === phone; });
    var s = seniorByPhone(c.db, phone);
    var own = s && s.owner_id === c.userId;
    return R(200, {
      inUseAsUser: !!u, inUseAsSenior: !!s, inUseAsSeniorOwned: !!own,
      userProfile: u ? { id: u.id, name: u.display_name, email: u.email, dateOfBirth: u.date_of_birth || null } : null,
      seniorProfile: s ? { id: s.id, name: s.name } : null
    });
  });

  // BEDÜRFTIGE
  route('POST', '/api/seniors/initiate', true, function (c) {
    var b = c.body, db = c.db;
    if (!b.name || !b.seniorPhone || !b.checkTime || !b.timezone) return err(400, 'Fehlende Pflichtfelder');
    if (seniorByPhone(db, b.seniorPhone)) return err(409, 'Diese Nummer ist bereits als Bedürftige/r registriert');
    var me = byId(db.users, c.userId);
    if (me && me.phone === b.seniorPhone) return err(409, 'Das ist Ihre eigene Nummer');
    var ex = find(db.users, function (x) { return x.phone === b.seniorPhone && x.phone_verified; });
    var id = uid(), code = genCode();
    db.pending_seniors.push({ id: id, owner_id: c.userId, name: ex ? ex.display_name : b.name, senior_phone: b.seniorPhone, check_time: b.checkTime, timezone: b.timezone, check_message: b.checkMessage || null, date_of_birth: b.dateOfBirth || (ex ? ex.date_of_birth : null) || null, code: code, created_at: Date.now() });
    sendWhatsApp(db, b.seniorPhone, 'Ihr Daily Care Bestätigungscode: ' + code, 'verification');
    return R(200, { pendingId: id, demoCode: code });
  });
  route('POST', '/api/seniors/verify', true, function (c) {
    var db = c.db, p = find(db.pending_seniors, function (x) { return x.id === c.body.pendingId && x.owner_id === c.userId; });
    if (!p) return err(404, 'Nicht gefunden');
    if (Date.now() - p.created_at > 600000) return err(400, 'Code abgelaufen');
    if (p.code !== String(c.body.code).trim()) return err(400, 'Falscher Code');
    if (seniorByPhone(db, p.senior_phone)) return err(409, 'Nummer wurde zwischenzeitlich anderweitig registriert');
    var sid = uid();
    db.seniors.push({ id: sid, owner_id: c.userId, name: p.name, senior_phone: p.senior_phone, check_time: p.check_time, timezone: p.timezone, check_message: p.check_message, active: 1, last_check_date: null, last_status: null, date_of_birth: p.date_of_birth, created_at: Date.now() });
    db.pending_seniors = db.pending_seniors.filter(function (x) { return x.id !== p.id; });
    var mine = db.seniors.filter(function (s) { return s.owner_id === c.userId; }).map(function (s) { return s.id; });
    db.co_caregivers = db.co_caregivers.filter(function (cc) { return !(cc.phone === p.senior_phone && mine.indexOf(cc.senior_id) >= 0); });
    return R(200, { seniorId: sid, name: p.name, message: 'Erfolgreich angelegt' });
  });
  route('GET', '/api/seniors', true, function (c) {
    var db = c.db, uidv = c.userId;
    var own = db.seniors.filter(function (s) { return s.owner_id === uidv; }).sort(function (a, b) { return b.created_at - a.created_at; });
    var ownIds = own.map(function (s) { return s.id; });
    var co = [];
    db.co_caregivers.forEach(function (cc) {
      if (cc.user_id !== uidv || cc.status !== 'active' || !cc.can_read) return;
      var s = byId(db.seniors, cc.senior_id);
      if (s && ownIds.indexOf(s.id) < 0) { var o = clone(s); o.can_read = cc.can_read; o.can_edit = cc.can_edit; co.push(o); }
    });
    var ts = dayStartOf(today());
    function pend(sid) { return db.reminder_events.some(function (r) { return r.senior_id === sid && ['done', 'alarm', 'acknowledged'].indexOf(r.status) < 0 && r.requires_interaction === 1 && r.sent_at >= ts; }); }
    function linked(p) { return db.users.some(function (u) { return u.phone === p && u.phone_verified; }); }
    var out = own.map(function (s) { var o = clone(s); o.role = 'owner'; o.reminder_pending = pend(s.id); o.hasLinkedAccount = linked(s.senior_phone); return o; })
      .concat(co.map(function (o) { o.role = 'co'; o.reminder_pending = pend(o.id); o.hasLinkedAccount = linked(o.senior_phone); return o; }));
    return R(200, out);
  });
  route('GET', '/api/seniors/:id', true, function (c) {
    var a = accessCheck(c.db, c.userId, c.params.id);
    if (!a) return err(403, 'Kein Zugriff');
    var o = clone(a.senior); o.role = a.role; return R(200, o);
  });
  route('PUT', '/api/seniors/:id', true, function (c) {
    var a = accessCheck(c.db, c.userId, c.params.id, true);
    if (!a) return err(403, 'Kein Zugriff oder keine Bearbeitungsrechte');
    var b = c.body;
    if (!b.name || !b.checkTime || !b.timezone) return err(400, 'Fehlende Felder');
    var s = a.senior, changed = s.check_time !== b.checkTime;
    s.name = b.name; s.check_time = b.checkTime; s.timezone = b.timezone; s.check_message = b.checkMessage || null;
    if (b.dateOfBirth !== undefined) s.date_of_birth = b.dateOfBirth || null;
    if (changed) s.last_check_date = null;
    return R(200, { ok: true });
  });
  route('POST', '/api/seniors/:id/change-phone/initiate', true, function (c) {
    var a = accessCheck(c.db, c.userId, c.params.id, true);
    if (!a) return err(403, 'Keine Bearbeitungsrechte');
    var np = c.body.newPhone;
    if (!np) return err(400, 'Neue Telefonnummer erforderlich');
    if (phoneInUse(c.db, np, null, c.params.id)) return err(409, 'Diese Nummer ist bereits registriert');
    var code = genCode();
    a.senior.phone_change_code = code; a.senior.phone_change_new = np; a.senior.phone_change_exp = Date.now() + 600000;
    sendWhatsApp(c.db, np, 'Ihr Daily Care Bestätigungscode: ' + code, 'verification');
    return R(200, { ok: true, demoCode: code });
  });
  route('POST', '/api/seniors/:id/change-phone/verify', true, function (c) {
    var a = accessCheck(c.db, c.userId, c.params.id, true);
    if (!a) return err(403, 'Keine Bearbeitungsrechte');
    var s = a.senior;
    if (!s.phone_change_code || Date.now() > s.phone_change_exp) return err(400, 'Code abgelaufen – bitte erneut anfordern');
    if (s.phone_change_code !== String(c.body.code).trim()) return err(400, 'Falscher Code');
    if (phoneInUse(c.db, s.phone_change_new, null, s.id)) return err(409, 'Diese Nummer wurde zwischenzeitlich anderweitig registriert');
    s.senior_phone = s.phone_change_new; s.phone_change_code = null; s.phone_change_new = null; s.phone_change_exp = null;
    return R(200, { ok: true, newPhone: s.senior_phone });
  });
  route('DELETE', '/api/seniors/:id', true, function (c) {
    var s = byId(c.db.seniors, c.params.id);
    if (!s || s.owner_id !== c.userId) return err(403, 'Nur der Besitzer kann löschen');
    removeSeniors(c.db, [s.id]);
    return R(200, { ok: true });
  });
  route('POST', '/api/seniors/:id/reset-alarm', true, function (c) {
    var db = c.db, a = accessCheck(db, c.userId, c.params.id);
    if (!a) return err(403, 'Kein Zugriff');
    var t = today();
    db.check_events.forEach(function (e) {
      if (e.senior_id === a.senior.id && ['no_response', 'help', 'waiting', 'reminded', 'reminded2'].indexOf(e.status) >= 0) e.status = 'acknowledged';
    });
    a.senior.last_status = 'ok'; a.senior.last_check_date = t;
    db.reminder_events.forEach(function (r) { if (r.senior_id === a.senior.id && r.status === 'alarm') { r.status = 'acknowledged'; r.next_escalation_at = null; } });
    var u = byId(db.users, c.userId);
    logMsg(db, 'system', '', 'Alarm deaktiviert von ' + ((u && u.display_name) || 'Familienangehörige/r'), 'alarm_ack', a.senior.id);
    return R(200, { ok: true });
  });
  route('POST', '/api/trigger/:seniorId', true, function (c) {
    var a = accessCheck(c.db, c.userId, c.params.seniorId);
    if (!a) return err(403, 'Kein Zugriff');
    var conflict = checkInConflict(c.db, a.senior);
    if (conflict) return err(409, conflict);
    triggerCheckIn(c.db, a.senior);
    return R(200, { ok: true });
  });

  // MITBERECHTIGTE
  function ownSenior(c, sid) { var s = byId(c.db.seniors, sid); return s && s.owner_id === c.userId ? s : null; }
  route('GET', '/api/seniors/:id/co-caregivers', true, function (c) {
    if (!accessCheck(c.db, c.userId, c.params.id)) return err(403, 'Kein Zugriff');
    var rows = c.db.co_caregivers.filter(function (cc) { return cc.senior_id === c.params.id; }).sort(function (a, b) { return a.created_at - b.created_at; });
    return R(200, rows.map(function (cc) {
      var u = userByPhone(c.db, cc.phone), o = clone(cc);
      o.userProfile = u ? { id: u.id, display_name: u.display_name, email: u.email } : null;
      return o;
    }));
  });
  route('POST', '/api/seniors/:id/co-caregivers', true, function (c) {
    var db = c.db, s = ownSenior(c, c.params.id);
    if (!s) return err(403, 'Nur der Besitzer kann Mitberechtigte hinzufügen');
    var phone = c.body.phone;
    if (!phone) return err(400, 'Telefonnummer erforderlich');
    var me = byId(db.users, c.userId);
    if (me && me.phone === phone) return err(400, 'Das ist Ihre eigene Nummer');
    if (s.senior_phone === phone) return err(400, 'Das ist die Nummer der Bedürftigen');
    if (find(db.seniors, function (x) { return x.senior_phone === phone && x.owner_id === c.userId && x.id !== s.id; }))
      return err(409, 'Diese Nummer ist bereits als Bedürftige/r in Ihrem Account eingetragen');
    var ex = find(db.co_caregivers, function (cc) { return cc.senior_id === s.id && cc.phone === phone; });
    if (ex && ex.status === 'blocked') return err(409, 'Diese Nummer wurde für diese Person gesperrt und kann nicht erneut hinzugefügt werden');
    if (ex && ex.status === 'active') return err(409, 'Diese Nummer ist bereits als Mitberechtigte/r eingetragen');
    var linked = find(db.users, function (u) { return u.phone === phone && u.phone_verified; });
    var code = null, exp = null;
    if (!linked) {
      code = genCode(); exp = Date.now() + 86400000;
      sendWhatsApp(db, phone, ((me && me.display_name) || 'Jemand') + ' hat Sie als Mitberechtigte/r für Daily Care Assistant hinzugefügt.\n\nIhr Bestätigungscode: *' + code + '*\n\nBitte antworten Sie mit diesem Code um Ihre Nummer zu bestätigen.', 'verification');
    }
    var id = uid();
    db.co_caregivers.push({ id: id, senior_id: s.id, phone: phone, user_id: linked ? linked.id : null, can_read: 1, can_edit: c.body.canEdit ? 1 : 0, notifications: 1, status: 'active', phone_verified: linked ? 1 : 0, phone_code: code, phone_code_exp: exp, created_at: Date.now() });
    return R(200, { id: id, userProfile: linked ? { id: linked.id, display_name: linked.display_name, email: linked.email } : null, phoneVerified: linked ? 1 : 0, demoCode: code });
  });
  function ccUpdate(c, fields) {
    if (!ownSenior(c, c.params.seniorId)) return err(403, 'Nur der Besitzer kann Berechtigungen ändern');
    var cc = find(c.db.co_caregivers, function (x) { return x.id === c.params.ccId && x.senior_id === c.params.seniorId; });
    if (cc) for (var k in fields) cc[k] = fields[k] ? 1 : 0;
    return R(200, { ok: true });
  }
  route('PUT', '/api/seniors/:seniorId/co-caregivers/:ccId', true, function (c) {
    return ccUpdate(c, { can_read: c.body.canRead, can_edit: c.body.canEdit, notifications: c.body.notifications });
  });
  route('PATCH', '/api/seniors/:seniorId/co-caregivers/:ccId', true, function (c) {
    var f = {}, any = false;
    ['can_read', 'can_edit', 'notifications'].forEach(function (k) { if (k in c.body) { f[k] = c.body[k]; any = true; } });
    if (!any) return err(400, 'Keine gültigen Felder');
    return ccUpdate(c, f);
  });
  route('DELETE', '/api/seniors/:seniorId/co-caregivers/:ccId', true, function (c) {
    if (!ownSenior(c, c.params.seniorId)) return err(403, 'Nur der Besitzer kann Mitberechtigte entfernen');
    c.db.co_caregivers = c.db.co_caregivers.filter(function (x) { return !(x.id === c.params.ccId && x.senior_id === c.params.seniorId); });
    return R(200, { ok: true });
  });
  route('POST', '/api/seniors/:seniorId/co-caregivers/:ccId/verify', true, function (c) {
    if (!ownSenior(c, c.params.seniorId)) return err(403, 'Kein Zugriff');
    var cc = find(c.db.co_caregivers, function (x) { return x.id === c.params.ccId && x.senior_id === c.params.seniorId; });
    if (!cc) return err(404, 'Nicht gefunden');
    if (cc.phone_verified) return R(200, { ok: true, alreadyVerified: true });
    if (!cc.phone_code || Date.now() > cc.phone_code_exp) return err(400, 'Code abgelaufen – bitte erneut senden');
    if (cc.phone_code !== String(c.body.code).trim()) return err(400, 'Falscher Code');
    cc.phone_verified = 1; cc.phone_code = null; cc.phone_code_exp = null;
    var u = find(c.db.users, function (x) { return x.phone === cc.phone && x.phone_verified; });
    if (u) cc.user_id = u.id;
    return R(200, { ok: true });
  });
  route('POST', '/api/seniors/:seniorId/co-caregivers/:ccId/resend-otp', true, function (c) {
    if (!ownSenior(c, c.params.seniorId)) return err(403, 'Kein Zugriff');
    var cc = find(c.db.co_caregivers, function (x) { return x.id === c.params.ccId && x.senior_id === c.params.seniorId; });
    if (!cc) return err(404, 'Nicht gefunden');
    if (cc.phone_verified) return R(200, { ok: true, alreadyVerified: true });
    var code = genCode();
    cc.phone_code = code; cc.phone_code_exp = Date.now() + 86400000;
    sendWhatsApp(c.db, cc.phone, 'Ihr neuer Daily Care Bestätigungscode: *' + code + '*\nBitte antworten Sie mit diesem Code.', 'verification');
    return R(200, { ok: true, demoCode: code });
  });

  // ERINNERUNGEN
  route('GET', '/api/seniors/:id/reminders', true, function (c) {
    var db = c.db;
    if (!accessCheck(db, c.userId, c.params.id)) return err(403, 'Kein Zugriff');
    var rows = db.reminders.filter(function (r) { return r.senior_id === c.params.id && r.active; })
      .sort(function (a, b) { return a.send_time < b.send_time ? -1 : a.send_time > b.send_time ? 1 : 0; });
    return R(200, rows.map(function (r) {
      var o = clone(r);
      var ev = find(db.reminder_events, function (e) { return e.reminder_id === r.id && ['done', 'alarm', 'acknowledged'].indexOf(e.status) < 0; });
      o.active_event_status = ev ? ev.status : null; o.active_event_id = ev ? ev.id : null;
      return o;
    }));
  });
  route('POST', '/api/seniors/:id/reminders', true, function (c) {
    if (!accessCheck(c.db, c.userId, c.params.id, true)) return err(403, 'Keine Bearbeitungsrechte');
    var b = c.body;
    if (!b.message || !b.sendTime) return err(400, 'message und sendTime erforderlich');
    var id = uid();
    c.db.reminders.push({ id: id, senior_id: c.params.id, message: b.message, send_time: b.sendTime, active: 1, last_sent_date: null, is_daily: b.isDaily === false ? 0 : 1, start_date: b.startDate || null, end_date: b.endDate || null, requires_interaction: b.requiresInteraction === false ? 0 : 1 });
    return R(200, { id: id });
  });
  route('DELETE', '/api/reminders/:id', true, function (c) {
    var r = remById(c.db, c.params.id);
    if (!r) return err(404, 'Nicht gefunden');
    if (!accessCheck(c.db, c.userId, r.senior_id, true)) return err(403, 'Keine Bearbeitungsrechte');
    r.active = 0;
    c.db.reminder_events.forEach(function (e) { if (e.reminder_id === r.id && ['done', 'alarm', 'acknowledged'].indexOf(e.status) < 0) { e.status = 'acknowledged'; e.next_escalation_at = null; } });
    return R(200, { ok: true });
  });
  route('POST', '/api/reminders/:id/send', true, function (c) {
    var r = remById(c.db, c.params.id);
    if (!r || !r.active) return err(404, 'Erinnerung nicht gefunden.');
    var a = accessCheck(c.db, c.userId, r.senior_id);
    if (!a) return err(403, 'Kein Zugriff');
    if (!sendReminder(c.db, r, a.senior)) return err(409, 'Diese Erinnerung wartet bereits auf eine Antwort.');
    return R(200, { ok: true });
  });

  // DASHBOARD-DATEN
  function accessibleSeniorIds(db, userId, needRead) {
    var ids = db.seniors.filter(function (s) { return s.owner_id === userId; }).map(function (s) { return s.id; });
    db.co_caregivers.forEach(function (cc) { if (cc.user_id === userId && cc.status === 'active' && (!needRead || cc.can_read) && ids.indexOf(cc.senior_id) < 0 && byId(db.seniors, cc.senior_id)) ids.push(cc.senior_id); });
    return ids;
  }
  route('GET', '/api/messages', true, function (c) {
    var db = c.db, phones = {};
    accessibleSeniorIds(db, c.userId, false).forEach(function (id) { phones[byId(db.seniors, id).senior_phone] = 1; });
    var u = byId(db.users, c.userId); if (u && u.phone) phones[u.phone] = 1;
    // Demo: auch Nachrichten an Mitberechtigte der eigenen Bedürftigen zeigen (WhatsApp-Simulator)
    db.co_caregivers.forEach(function (cc) { var s = byId(db.seniors, cc.senior_id); if (s && s.owner_id === c.userId) phones[cc.phone] = 1; });
    var all = db.messages_log.slice().sort(function (a, b) { return b.ts - a.ts || b.id - a.id; }).slice(0, 200);
    return R(200, all.filter(function (m) { return phones[m.phone]; }));
  });
  route('GET', '/api/seniors/:id/caregiver-messages', true, function (c) {
    var db = c.db;
    if (!accessCheck(db, c.userId, c.params.id)) return err(403, 'Kein Zugriff');
    var u = byId(db.users, c.userId), sid = c.params.id;
    var out = db.messages_log.filter(function (m) {
      if (u && u.phone && m.phone === u.phone && m.senior_id === sid && m.direction === 'out' && ['alert', 'info', 'free_text', 'message'].indexOf(m.kind) >= 0) return true;
      return m.senior_id === sid && (m.direction === 'in' || m.direction === 'senior') && ['senior_message', 'free_text', 'hilfe', 'incoming', 'reminder_response'].indexOf(m.kind) >= 0;
    });
    return R(200, out.sort(function (a, b) { return a.ts - b.ts; }));
  });
  route('GET', '/api/my-notifications', true, function (c) {
    var u = byId(c.db.users, c.userId);
    if (!u || !u.phone) return R(200, []);
    var sid = c.query.get('seniorId');
    return R(200, c.db.messages_log.filter(function (m) {
      return m.phone === u.phone && m.direction === 'out' && (m.kind === 'alert' || m.kind === 'info') && (!sid || m.senior_id === sid);
    }).sort(function (a, b) { return a.ts - b.ts; }).slice(-300));
  });
  route('GET', '/api/push/vapid-key', false, function () { return R(200, { publicKey: null, demo: true }); });
  route('POST', '/api/push/subscribe', true, function () { return R(200, { ok: true, demo: true }); });
  route('DELETE', '/api/push/subscribe', true, function () { return R(200, { ok: true, demo: true }); });
  route('GET', '/api/contacts', true, function (c) {
    var db = c.db, out = {};
    function ini(n) { return String(n).split(' ').map(function (p) { return p[0]; }).join('').toUpperCase().slice(0, 2); }
    var own = db.seniors.filter(function (s) { return s.owner_id === c.userId; });
    accessibleSeniorIds(db, c.userId, false).forEach(function (id) { var s = byId(db.seniors, id); if (!out[s.senior_phone]) out[s.senior_phone] = { label: s.name + ' · Bedürftige/r', role: 'senior', ini: ini(s.name) }; });
    var me = byId(db.users, c.userId);
    if (me && me.phone) out[me.phone] = { label: (me.display_name || 'Ich') + ' · Familienangehörige/r', role: 'family', ini: (me.display_name || '?').slice(0, 2).toUpperCase() };
    own.forEach(function (s) {
      db.co_caregivers.forEach(function (cc) {
        if (cc.senior_id !== s.id || cc.status !== 'active' || out[cc.phone]) return;
        var u = cc.user_id ? byId(db.users, cc.user_id) : null, dn = u ? u.display_name : null;
        out[cc.phone] = { label: (dn || cc.phone) + ' · Familienangehörige/r', role: 'family', ini: (dn || cc.phone.slice(-2)).slice(0, 2).toUpperCase() };
      });
    });
    return R(200, out);
  });
  route('GET', '/api/seniors/:id/today', true, function (c) {
    var db = c.db, a = accessCheck(db, c.userId, c.params.id);
    if (!a) return err(403, 'Kein Zugriff');
    var t = today(), ds = dayStartOf(t), de = ds + 86400000;
    return R(200, {
      events: db.check_events.filter(function (e) { return e.senior_id === a.senior.id && e.sent_at >= ds && e.sent_at < de; }).sort(function (x, y) { return x.sent_at - y.sent_at; }),
      messages: db.messages_log.filter(function (m) { return m.phone === a.senior.senior_phone && m.direction === 'in' && m.ts >= ds && m.ts < de; }).sort(function (x, y) { return x.ts - y.ts; }),
      reminders: db.reminders.filter(function (r) { return r.senior_id === a.senior.id && r.active; }),
      checkTime: a.senior.check_time, today: t
    });
  });
  route('GET', '/api/events', true, function (c) {
    var db = c.db, ids = accessibleSeniorIds(db, c.userId, false);
    return R(200, db.check_events.filter(function (e) { return ids.indexOf(e.senior_id) >= 0; })
      .sort(function (a, b) { return b.sent_at - a.sent_at; }).slice(0, 50)
      .map(function (e) { var o = clone(e); var s = byId(db.seniors, e.senior_id); o.senior_name = s ? s.name : null; return o; }));
  });
  route('GET', '/api/tagesablauf', true, function (c) {
    var db = c.db;
    var date = c.query.get('date') || today();
    var filter = c.query.get('senior_id');
    var ds = dayStartOf(date), de = ds + 86400000;
    var ids = accessibleSeniorIds(db, c.userId, true);
    if (!ids.length) return R(200, []);
    if (filter && ids.indexOf(filter) >= 0) ids = [filter];
    var name = {}; ids.forEach(function (id) { name[id] = byId(db.seniors, id).name; });
    var ev = [];
    function inDay(ts) { return ts >= ds && ts < de; }
    db.check_events.filter(function (e) { return ids.indexOf(e.senior_id) >= 0 && inDay(e.sent_at); }).forEach(function (e) {
      var n = name[e.senior_id], ok = e.status === 'ok';
      ev.push({ ts: e.sent_at, senior_name: n, type: 'checkin_sent', label: '1. Versuch: Daily Check gesendet' });
      if (e.responded_at && e.response) {
        var r = e.response.trim().toLowerCase();
        if (ok) ev.push({ ts: e.responded_at, senior_name: n, type: 'response_ok', label: 'Antwort: „' + e.response + '"' });
        else if (/^(nein|n|no)/.test(r) || /^(hilfe|help|sos|notfall|🆘)/.test(r)) ev.push({ ts: e.responded_at, senior_name: n, type: 'response_alarm', label: 'Antwort: „' + e.response + '"' });
      }
      if (ok) return;
      if (e.reminder_sent_at) ev.push({ ts: e.reminder_sent_at, senior_name: n, type: 'reminder_attempt', label: '2. Versuch gesendet · Familie informiert' });
      if (e.alert_sent_at) ev.push({ ts: e.alert_sent_at, senior_name: n, type: 'alarm', label: 'Alarm · Familie alarmiert' });
    });
    db.reminder_events.filter(function (r) { return ids.indexOf(r.senior_id) >= 0 && inDay(r.sent_at); }).forEach(function (re) {
      var n = name[re.senior_id], rem = remById(db, re.reminder_id), msg = rem ? buildMessage(rem.message, n) : '';
      ev.push({ ts: re.sent_at, senior_name: n, type: 'scheduled_reminder', label: 'Erinnerung gesendet', body: msg });
      if (re.responded_at) {
        var done = re.status === 'done';
        ev.push({ ts: re.responded_at, senior_name: n, type: done ? 'reminder_ok' : 'reminder_not_yet', label: done ? 'Erledigt: „' + re.response + '"' : 'Noch nicht: „' + re.response + '"' });
      }
      if (re.reminded_1_at) ev.push({ ts: re.reminded_1_at, senior_name: n, type: 'reminder_followup', label: 'Erinnerung wiederholt (2. Versuch)', body: msg });
      if (re.alert_sent_at) ev.push({ ts: re.alert_sent_at, senior_name: n, type: 'reminder_alarm', label: 'Alarm · Familie alarmiert' });
    });
    db.messages_log.filter(function (m) { return m.senior_id && ids.indexOf(m.senior_id) >= 0 && inDay(m.ts); }).forEach(function (m) {
      var n = name[m.senior_id];
      if (m.kind === 'free_text' || m.kind === 'senior_message') {
        // Nur Nachrichten der Bedürftigen selbst (nicht die Weiterleitungen an die Familie)
        if (m.direction === 'out') return;
        ev.push({ ts: m.ts, senior_name: n, type: 'free_text', label: '💬 Nachricht', body: m.body });
      } else if (m.kind === 'hilfe') {
        ev.push({ ts: m.ts, senior_name: n, type: 'response_alarm', label: '🆘 Hilferuf · Familie alarmiert' });
      } else if (m.kind === 'alarm_ack') {
        ev.push({ ts: m.ts, senior_name: n, type: 'alarm_ack', label: 'Alarm deaktiviert', body: m.body });
      }
    });
    ev.sort(function (a, b) { return a.ts - b.ts; });
    return R(200, ev);
  });
  route('POST', '/api/webhook/whatsapp', false, function (c) {
    if (!c.body.from || !c.body.body) return err(400, 'from und body erforderlich');
    return R(200, webhook(c.db, c.body.from, String(c.body.body)));
  });

  // ── Dispatcher ───────────────────────────────────────────────────────────────
  function handle(method, url, bodyText) {
    var path = url.pathname;
    var i = path.indexOf('/api/');
    path = path.slice(i);
    var db = load();
    var userId = getSession();
    if (userId && !byId(db.users, userId)) { userId = null; setSession(null); }
    var body = {};
    if (bodyText) { try { body = JSON.parse(bodyText) || {}; } catch (e) { body = {}; } }
    for (var k = 0; k < routes.length; k++) {
      var r = routes[k];
      if (r.method !== method) continue;
      var m = path.match(r.re);
      if (!m) continue;
      if (r.auth && !userId) return R(401, { error: 'Nicht angemeldet' });
      var params = {};
      r.keys.forEach(function (key, j) { params[key] = decodeURIComponent(m[j + 1]); });
      var ctx = { db: db, userId: userId, body: body, params: params, query: url.searchParams, setSession: setSession };
      var res;
      try { res = r.fn(ctx); } catch (e) { console.error('[Demo-API]', e); return R(500, { error: 'Interner Fehler (Demo): ' + e.message }); }
      if (method !== 'GET') save(db);
      return res;
    }
    return R(404, { error: 'Nicht gefunden (Demo-API): ' + method + ' ' + path });
  }

  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var urlStr = (typeof input === 'string') ? input : (input && input.url) ? input.url : String(input);
    var url;
    try { url = new URL(urlStr, location.href); } catch (e) { url = null; }
    if (!url || url.pathname.indexOf('/api/') < 0) {
      if (origFetch) return origFetch(input, init);
      return Promise.reject(new TypeError('fetch nicht verfügbar'));
    }
    var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    var bodyP = (init && init.body != null) ? Promise.resolve(String(init.body))
      : (input && typeof input.text === 'function' && method !== 'GET') ? input.text() : Promise.resolve('');
    return bodyP.then(function (bodyText) {
      return new Promise(function (resolve) {
        setTimeout(function () {
          var r = handle(method, url, bodyText);
          resolve(new Response(JSON.stringify(r.data), { status: r.status, headers: { 'Content-Type': 'application/json' } }));
        }, 40 + Math.random() * 80);
      });
    });
  };

  // Service Worker / Push in der Demo deaktivieren
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.register) {
      navigator.serviceWorker.register = function () { return Promise.reject(new Error('Demo: Service Worker deaktiviert')); };
    }
  } catch (e) {}

  // ── Öffentliche Demo-Helfer ─────────────────────────────────────────────────
  window.DCA_DEMO = {
    reset: function () { sdel(DB_KEY); sdel(SESSION_KEY); },
    tick: tick
  };

  // Cron starten
  try { tick(); } catch (e) { console.error('[Demo-Cron]', e); }
  setInterval(function () { try { tick(); } catch (e) { console.error('[Demo-Cron]', e); } }, 5000);

  // ── Demo-Steuerung (schwebendes Panel auf Seiten mit Login) ────────────────
  var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  var PUBLIC_PAGES = ['', 'index.html', 'landing.html', 'login.html', 'register.html', 'forgot-password.html', 'reset-password.html'];

  function refreshPage() {
    try {
      if (typeof window.load === 'function') window.load(true);
      if (typeof window.loadCaregiverChat === 'function') window.loadCaregiverChat();
      if (typeof window.loadSeniorChat === 'function' && document.getElementById('shell-senior') && document.getElementById('shell-senior').style.display === 'flex') window.loadSeniorChat();
      if (typeof window.loadChat === 'function') window.loadChat();
    } catch (e) {}
  }

  function demoAction(kind, sid) {
    var db = load();
    var s = byId(db.seniors, sid);
    if (!s && kind !== 'reset') return;
    if (kind === 'checkin') {
      var conflict = checkInConflict(db, s);
      if (conflict) return conflict;
      triggerCheckIn(db, s);
    }
    else if (kind === 'yes') webhook(db, s.senior_phone, 'Ja, alles gut');
    else if (kind === 'no') webhook(db, s.senior_phone, 'Nein');
    else if (kind === 'help') webhook(db, s.senior_phone, 'Hilfe');
    else if (kind === 'msg') webhook(db, s.senior_phone, 'Kannst du mir morgen Brot mitbringen? 🍞');
    else if (kind === 'skip') {
      var ev = openEventOf(db, s.id);
      if (!ev && ['help', 'no_response'].indexOf(s.last_status) >= 0) return 'Der Demo-Alarm wartet auf Bestätigung.';
      if (!ev) { triggerCheckIn(db, s); ev = openEventOf(db, s.id); }
      // Zeit vorspulen: nächster Eskalationsschritt wird sofort fällig
      if (ev.status === 'waiting') ev.sent_at = Date.now() - STEP1 - 1000;
      else if (ev.status === 'reminded') ev.sent_at = Date.now() - STEP2 - 1000;
    }
    save(db);
    tick();
    refreshPage();
  }

  function buildPanel() {
    if (PUBLIC_PAGES.indexOf(page) >= 0 || !getSession()) return;
    var nav = document.querySelector('.nav');
    var controls = nav && (nav.querySelector('.nav-right') || nav.lastElementChild);
    if (!controls) return;
    nav.classList.add('dca-has-demo');
    if (page === 'inbox.html') {
      var back = document.createElement('a');
      back.className = 'nav-icon';
      back.href = 'dashboard.html';
      back.setAttribute('aria-label', 'Zur Übersicht');
      back.title = 'Zur Übersicht';
      back.textContent = '←';
      controls.prepend(back);
    }
    var navUser = document.getElementById('nav-user');
    if (navUser) navUser.classList.add('nav-user');
    var tab = document.createElement('button');
    tab.type = 'button';
    tab.id = 'dca-demo-tab'; tab.textContent = 'Demo';
    tab.setAttribute('aria-haspopup', 'dialog');
    var panel = document.createElement('dialog');
    panel.id = 'dca-demo-panel';
    panel.setAttribute('aria-labelledby', 'dca-demo-title');
    panel.innerHTML =
      '<button type="button" class="x" aria-label="Schließen">×</button>' +
      '<h2 id="dca-demo-title">Demo-Steuerung</h2>' +
      '<p>Die Antworten und Benachrichtigungen dieser Demo bleiben im Browser.</p>' +
      '<div id="dca-demo-actions"><label for="dca-demo-sel">Person auswählen</label><select id="dca-demo-sel"></select>' +
      '<div class="dca-demo-grid">' +
      '<button type="button" data-k="checkin">Check-in starten</button>' +
      '<button type="button" data-k="yes">„Ja, alles gut“</button>' +
      '<button type="button" data-k="no">„Nein“ (Alarm)</button>' +
      '<button type="button" data-k="help">Hilferuf</button>' +
      '<button type="button" data-k="msg">Freie Nachricht</button>' +
      '<button type="button" data-k="skip">Zeit vorspulen</button></div></div>' +
      '<p id="dca-demo-empty" hidden>In diesem Konto sind noch keine Personen hinterlegt.</p>' +
      '<p id="dca-demo-status" role="status"></p>' +
      '<div class="dca-demo-links"><a href="landing.html">Ansicht wechseln</a><button type="button" data-k="reset">Demo zurücksetzen</button></div>';
    controls.appendChild(tab);
    document.body.appendChild(panel);
    var select = panel.querySelector('select');
    var status = panel.querySelector('#dca-demo-status');
    tab.addEventListener('click', function () {
      var db = load(), userId = getSession(), user = byId(db.users, userId);
      var ids = accessibleSeniorIds(db, userId, false);
      var linked = user && seniorByPhone(db, user.phone);
      if (linked && ids.indexOf(linked.id) < 0) ids.unshift(linked.id);
      var previous = select.value;
      select.replaceChildren();
      ids.forEach(function (id) {
        var senior = byId(db.seniors, id);
        select.add(new Option(senior.name, id));
      });
      if (ids.indexOf(previous) >= 0) select.value = previous;
      panel.querySelector('#dca-demo-actions').hidden = !ids.length;
      panel.querySelector('#dca-demo-empty').hidden = Boolean(ids.length);
      status.textContent = '';
      panel.showModal();
    });
    panel.querySelector('.x').addEventListener('click', function () { panel.close(); });
    panel.addEventListener('click', function (event) {
      var button = event.target.closest('[data-k]');
      if (!button) return;
      var action = button.dataset.k;
      if (action === 'reset') {
        if (window.confirm('Alle Änderungen an den lokalen Demo-Daten zurücksetzen?')) {
          window.DCA_DEMO.reset();
          location.replace('landing.html');
        }
        return;
      }
      var note = demoAction(action, select.value);
      status.textContent = note || 'Simuliert: ' + button.textContent + ' · ' + select.selectedOptions[0].textContent;
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildPanel);
  else buildPanel();
})();
