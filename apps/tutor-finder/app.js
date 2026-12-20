/*
 * TutorFinder — web port of the Android app (Kotlin / Jetpack Compose / Firebase).
 * Firebase Auth + Firestore are replaced by an in-memory store mirrored to
 * localStorage (best effort). Cloud Functions (push notifications, rating
 * aggregation) are simulated client-side. All people and data are fictional.
 */
(function () {
  'use strict';

  // ── Constants (mirroring the Kotlin sources) ─────────────────────────────
  var STORE_KEY = 'tutorfinder-web-demo-v1';
  var SESSION_KEY = 'tutorfinder-web-demo-session';
  var DEMO_PW = 'demo123';
  var DEMO_STUDENT = 'lena@demo.app';
  var DEMO_TUTOR = 'jonas@demo.app';
  var demoSchedules = {
    'jonas@demo.app': [[1, 2, 3, 4, 5], [9, 10, 11, 15, 16, 17]],
    'sofia@demo.app': [[1, 3, 5, 6], [10, 11, 12, 13]],
    'daniel@demo.app': [[2, 4, 6], [14, 15, 16, 17, 18, 19]],
    'clara@demo.app': [[0, 1, 2, 3, 4, 5, 6], [8, 9, 18, 19, 20]],
    'mehmet@demo.app': [[3, 4, 5, 6, 0], [11, 12, 13, 16, 17]]
  };

  var ALL_SUBJECTS = ['Math', 'Language', 'Science', 'History'];
  var TUTOR_LEVELS = ['Middle school', 'Highschool', 'Bachelors'];
  var STUDENT_LEVELS = ['Primary School', 'Middle school', 'Highschool', 'Bachelors'];
  var PREFERENCES = ['Online', 'Face to face'];
  var TIME_SLOTS = [];
  for (var h = 0; h < 24; h++) TIME_SLOTS.push(h + ':00');
  var DAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

  // ── Safe storage ─────────────────────────────────────────────────────────
  function storageGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function storageRemove(k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  // ── Small helpers ────────────────────────────────────────────────────────
  function $(sel) { return document.querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function uid(p) { return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (b.indexOf(a[i]) < 0) return false;
    return true;
  }
  function today0() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function dateKey(y, m, d) { return y + '-' + pad2(m + 1) + '-' + pad2(d); }
  function dateKeyOf(d) { return dateKey(d.getFullYear(), d.getMonth(), d.getDate()); }
  function dk(offset) { var d = today0(); d.setDate(d.getDate() + offset); return dateKeyOf(d); }
  function slotHour(s) { return parseInt(String(s).split(':')[0], 10); }
  function daysInMonth(y, m0) { return new Date(y, m0 + 1, 0).getDate(); }
  function mondayOffset(y, m0) { return (new Date(y, m0, 1).getDay() + 6) % 7; } // 0 = Monday
  function decodeDate(key, slot) {
    var parts = String(key).split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2], slot ? slotHour(slot) : 0);
  }
  function migrateDate(key, referenceTime) {
    var old = /^(\d{1,2})\/(\d{1,2})$/.exec(key);
    if (!old) return key;
    var reference = new Date(referenceTime || Date.now());
    var year = reference.getFullYear(), month = +old[1] - 1, day = +old[2];
    var candidates = [year - 1, year, year + 1].map(function (y) { return new Date(y, month, day); });
    candidates.sort(function (a, b) { return Math.abs(a - reference) - Math.abs(b - reference); });
    return dateKeyOf(candidates[0]);
  }

  // DashboardComponents.kt → isSessionPast / formatSessionDateTime
  function isSessionPast(key, slot) { return decodeDate(key, slot) <= new Date(); }
  var dateLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  function formatSessionDateTime(key, slot) { return dateLabel.format(decodeDate(key)) + ' at ' + slot; }
  function hhmm(ts) { var d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }

  // ── Icons (Material Icons paths) ─────────────────────────────────────────
  var ICON = {
    person: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
    back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
    star: 'M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
    starBorder: 'M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z',
    del: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    send: 'M2.01 21L23 12 2.01 3 2 10l15 2-15 2z',
    left: 'M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z',
    right: 'M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z',
    check: 'M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z'
  };
  function icon(name, size, color) {
    size = size || 24;
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="' + (color || 'currentColor') +
      '" aria-hidden="true"><path d="' + ICON[name] + '"/></svg>';
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  Mock backend (replaces Firebase Auth + Firestore)
  // ═════════════════════════════════════════════════════════════════════════
  var db = null;

  function makeDemoAvailability(email, reference = new Date()) {
    var [days, hours] = demoSchedules[email];
    var availability = {}, selected = [];
    var day = new Date(reference);
    for (var offset = 0; offset < 35; offset++, day.setDate(day.getDate() + 1)) {
      if (days.indexOf(day.getDay()) < 0) continue;
      var k = dateKeyOf(day), slots = {};
      selected.push(k);
      TIME_SLOTS.forEach(function (s) { slots[s] = hours.indexOf(slotHour(s)) >= 0; });
      availability[k] = slots;
    }
    return { selectedDates: selected, availability: availability };
  }
  function sameAvailability(actual, expected) {
    return sameSet(Object.keys(actual), Object.keys(expected)) && Object.keys(expected).every(function (day) {
      return TIME_SLOTS.every(function (slot) { return Boolean(actual[day][slot]) === Boolean(expected[day][slot]); });
    });
  }
  function blankUser(email, role) {
    return {
      email: email, role: role, name: '', bio: '', rating: 0, subjects: [], schoolLevel: [],
      preferences: '', price: '', photoUri: null, selectedDates: [], availability: {}, fcmToken: ''
    };
  }
  function tutor(email, name, subjects, levels, prefs, price, rating, bio) {
    var u = blankUser(email, 'Teach');
    u.name = name; u.subjects = subjects; u.schoolLevel = levels; u.preferences = prefs;
    u.price = price; u.rating = rating; u.bio = bio;
    Object.assign(u, makeDemoAvailability(email));
    return u;
  }
  function student(email, name, subjects, level) {
    var u = blankUser(email, 'Learn');
    u.name = name; u.subjects = subjects; u.schoolLevel = [level];
    return u;
  }

  function seed() {
    var now = Date.now(), H = 3600000;
    var users = {};
    [
      tutor(DEMO_TUTOR, 'Jonas Weber', ['Math', 'Science'], ['Highschool', 'Bachelors'], 'Online, Face to face', '15', 4.7,
        'Physics graduate who loves making calculus and mechanics click. Patient, structured, with plenty of worked examples.'),
      tutor('sofia@demo.app', 'Sofia Marin', ['Language', 'History'], ['Middle school', 'Highschool'], 'Online', '12', 4.8,
        'English & history tutor. I help with essays, exam preparation and building confidence when speaking.'),
      tutor('daniel@demo.app', 'Daniel Okafor', ['Science', 'Math'], ['Bachelors'], 'Face to face', '20', 4.2,
        'Chemistry PhD student. University-level science and statistics, lab report feedback included.'),
      tutor('clara@demo.app', 'Clara Lindqvist', ['Language'], ['Middle school'], 'Online', '10', 3.9,
        'Language teacher in training - grammar, reading comprehension and homework help for younger students.'),
      tutor('mehmet@demo.app', 'Mehmet Aydin', ['History', 'Language'], ['Highschool'], 'Face to face', '11', 4.4,
        'History enthusiast. Timelines, source analysis and essay structure made simple.'),
      student(DEMO_STUDENT, 'Lena Fischer', ['Math', 'Science'], 'Highschool'),
      student('tom@demo.app', 'Tom Becker', ['Math'], 'Bachelors'),
      student('aylin@demo.app', 'Aylin Yilmaz', ['Science', 'Language'], 'Middle school')
    ].forEach(function (u) { users[u.email] = u; });

    var passwords = {};
    Object.keys(users).forEach(function (e) { passwords[e] = DEMO_PW; });

    function sess(id, st, tu, dateKey, slot, status, message, rating, created) {
      return {
        id: id, studentEmail: st, studentName: users[st].name, tutorEmail: tu, tutorName: users[tu].name,
        dateKey: dateKey, timeSlot: slot, message: message, status: status, deletedBy: [],
        studentRating: rating == null ? null : rating, createdAt: now - created * H
      };
    }
    var nextJonas = users[DEMO_TUTOR].selectedDates.filter(function (key) { return key > dk(0); });
    var nextSofia = users['sofia@demo.app'].selectedDates.filter(function (key) { return key > dk(0); });
    var sessions = [
      sess('s1', DEMO_STUDENT, DEMO_TUTOR, nextJonas[0], '16:00', 'accepted', 'Hi Jonas! Could we go over integrals and the chain rule?', null, 30),
      sess('s2', DEMO_STUDENT, 'sofia@demo.app', nextSofia[1], '10:00', 'pending', 'Hello Sofia, I need help structuring my English essay.', null, 5),
      sess('s3', DEMO_STUDENT, 'daniel@demo.app', dk(-5), '15:00', 'accepted', 'Can you help me with my lab report on titration?', null, 200),
      sess('s4', DEMO_STUDENT, 'clara@demo.app', dk(-10), '9:00', 'accepted', 'Grammar revision before my exam, please!', 4, 320),
      sess('s5', 'tom@demo.app', DEMO_TUTOR, nextJonas[1], '17:00', 'pending', "Hi, I'm struggling with linear algebra, eigenvalues in particular.", null, 3),
      sess('s6', 'aylin@demo.app', DEMO_TUTOR, dk(-3), '10:00', 'accepted', 'Could you explain photosynthesis for my biology test?', 5, 150),
      sess('s7', 'aylin@demo.app', DEMO_TUTOR, nextJonas[2], '11:00', 'pending', 'Another session on cell biology would be great.', null, 1)
    ];

    function m(sender, text, hoursAgo) { return { id: uid('m'), senderEmail: sender, text: text, timestampMillis: now - hoursAgo * H }; }
    var chats = {
      s1: [m(DEMO_STUDENT, sessions[0].message, 30), m(DEMO_TUTOR, 'Sure, Lena! Bring your last worksheet and we will start there.', 29),
        m(DEMO_STUDENT, 'Perfect, see you then!', 28.5)],
      s2: [m(DEMO_STUDENT, sessions[1].message, 5)],
      s3: [m(DEMO_STUDENT, sessions[2].message, 200), m('daniel@demo.app', 'Of course. Send me your draft and we will go through it together.', 198),
        m(DEMO_STUDENT, 'Thanks, that really helped today!', 118)],
      s4: [m(DEMO_STUDENT, sessions[3].message, 320), m('clara@demo.app', 'Happy to help! We will focus on tenses first.', 318)],
      s5: [m('tom@demo.app', sessions[4].message, 3)],
      s6: [m('aylin@demo.app', sessions[5].message, 150), m(DEMO_TUTOR, 'Sure! I will prepare a few diagrams.', 149)],
      s7: [m('aylin@demo.app', sessions[6].message, 1)]
    };
    var notifications = {};
    notifications[DEMO_TUTOR] = [{ title: 'New session request', body: 'Aylin Yilmaz requested a session.', ts: now - H }];
    notifications[DEMO_STUDENT] = [{ title: 'Session accepted', body: 'Jonas Weber accepted your session request.', ts: now - 2 * H }];
    return { version: 3, users: users, passwords: passwords, sessions: sessions, chats: chats, notifications: notifications };
  }

  function migrateDb(parsed) {
    var originalSeed = parsed.sessions.find(function (s) { return s.id === 's1'; });
    parsed.sessions.forEach(function (s) { s.dateKey = migrateDate(s.dateKey, s.createdAt); });
    Object.values(parsed.users).forEach(function (u) {
      var originalTutor = originalSeed && Object.prototype.hasOwnProperty.call(demoSchedules, u.email);
      var reference = originalTutor ? originalSeed.createdAt : Date.now();
      u.selectedDates = (u.selectedDates || []).map(function (k) { return migrateDate(k, reference); });
      var availability = {};
      Object.keys(u.availability || {}).forEach(function (k) {
        availability[migrateDate(k, reference)] = u.availability[k];
      });
      u.availability = availability;
    });
    parsed.version = 2;
  }
  function refreshDemoAvailability() {
    // Existing demo sessions stay at their original dates. Renew only the default tutor schedules.
    var original = db.sessions.find(function (s) { return s.id === 's1'; });
    var originallySeeded = original && new Date(original.createdAt + 30 * 3600000);
    Object.keys(demoSchedules).forEach(function (email) {
      var user = db.users[email];
      if (!user) return;
      if (db.version < 3) {
        user.customAvailability = !originallySeeded || !sameAvailability(user.availability || {},
          makeDemoAvailability(email, originallySeeded).availability);
      }
      if (!user.customAvailability) Object.assign(user, makeDemoAvailability(email));
    });
    db.version = 3;
    persist();
  }

  function loadDb() {
    var raw = storageGet(STORE_KEY);
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.users && parsed.sessions) {
          db = parsed;
          if (!db.version) migrateDb(db);
          Object.values(db.users).forEach(function (u) {
            if (!Array.isArray(u.schoolLevel)) u.schoolLevel = u.schoolLevel ? [u.schoolLevel] : [];
          });
          refreshDemoAvailability();
          return;
        }
      } catch (e) { /* fall through to seed */ }
    }
    db = seed();
    persist();
  }
  function persist() { storageSet(STORE_KEY, JSON.stringify(db)); }

  // ── AuthRepository ───────────────────────────────────────────────────────
  var Auth = {
    firebaseMessage: function (code) {
      return {
        inUse: 'This email is already registered',
        weak: 'Password must be at least 6 characters',
        format: 'Invalid email address',
        wrong: 'Incorrect email or password'
      }[code] || 'An error occurred';
    },
    validEmail: function (e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); },
    login: function (email, pw) {
      if (!Auth.validEmail(email)) return { error: Auth.firebaseMessage('format') };
      var account = Object.keys(db.users).find(function (key) { return key.toLowerCase() === email && db.passwords[key] === pw; });
      return account ? { user: db.users[account] } : { error: Auth.firebaseMessage('wrong') };
    },
    register: function (email, pw, role) {
      if (!Auth.validEmail(email)) return { error: Auth.firebaseMessage('format') };
      if (pw.length < 6) return { error: Auth.firebaseMessage('weak') };
      if (Object.keys(db.users).some(function (key) { return key.toLowerCase() === email; })) return { error: Auth.firebaseMessage('inUse') };
      var u = blankUser(email, role);
      db.users[email] = u; db.passwords[email] = pw; persist();
      return { user: u };
    },
    saveUserProfile: function (u) { db.users[u.email] = u; persist(); }
  };

  // ── FirestoreRepository ─────────────────────────────────────────────────
  function visibleFor(email) { return function (s) { return s.deletedBy.indexOf(email) < 0; }; }
  var Repo = {
    tutors: function () { return Object.keys(db.users).map(function (k) { return db.users[k]; }).filter(function (u) { return u.role === 'Teach'; }); },
    session: function (id) { for (var i = 0; i < db.sessions.length; i++) if (db.sessions[i].id === id) return db.sessions[i]; return null; },
    activeForStudent: function (email) {
      return db.sessions.filter(function (s) { return s.studentEmail === email && (s.status === 'pending' || s.status === 'accepted'); }).filter(visibleFor(email));
    },
    activeForTutor: function (email) {
      return db.sessions.filter(function (s) { return s.tutorEmail === email && (s.status === 'pending' || s.status === 'accepted'); }).filter(visibleFor(email));
    },
    byTutorStatus: function (email, status) {
      return db.sessions.filter(function (s) { return s.tutorEmail === email && s.status === status; }).filter(visibleFor(email));
    },
    byStudentStatus: function (email, status) {
      return db.sessions.filter(function (s) { return s.studentEmail === email && s.status === status; }).filter(visibleFor(email));
    },
    freeSlots: function (stu, tut, key) {
      var selected = tut.availability[key] || {};
      return TIME_SLOTS.filter(function (slot) {
        if (!selected[slot] || isSessionPast(key, slot)) return false;
        return !db.sessions.some(function (s) {
          if (s.dateKey !== key || s.timeSlot !== slot) return false;
          var sameParties = s.studentEmail === stu.email && s.tutorEmail === tut.email;
          var overlapping = s.studentEmail === stu.email || s.tutorEmail === tut.email;
          return (s.status === 'accepted' && overlapping) || (s.status === 'pending' && sameParties);
        });
      });
    },
    sendSessionRequest: function (stu, tut, dateKey, timeSlot, message) {
      if (Repo.freeSlots(stu, tut, dateKey).indexOf(timeSlot) < 0) return null;
      var s = {
        id: uid('s'), studentEmail: stu.email, studentName: stu.name, tutorEmail: tut.email, tutorName: tut.name,
        dateKey: dateKey, timeSlot: timeSlot, message: message, status: 'pending', deletedBy: [], studentRating: null, createdAt: Date.now()
      };
      db.sessions.push(s);
      if (message.trim()) {
        db.chats[s.id] = [{ id: uid('m'), senderEmail: stu.email, text: message, timestampMillis: Date.now() }];
      }
      persist();
      CloudFunctions.onSessionRequestCreated(s);
      return s;
    },
    updateSessionStatus: function (id, status) {
      var s = Repo.session(id); if (!s || s.status !== 'pending') return false;
      if (status === 'accepted' && (isSessionPast(s.dateKey, s.timeSlot) || db.sessions.some(function (other) {
        return other.status === 'accepted' && other.dateKey === s.dateKey && other.timeSlot === s.timeSlot &&
          (other.tutorEmail === s.tutorEmail || other.studentEmail === s.studentEmail);
      }))) return false;
      var before = s.status;
      s.status = status; persist();
      CloudFunctions.onSessionRequestStatusChanged(before, s);
      return true;
    },
    deleteConversation: function (id, email) {
      var s = Repo.session(id); if (!s) return;
      if (s.deletedBy.indexOf(email) < 0) s.deletedBy.push(email);
      persist();
    },
    updateSessionRating: function (id, rating) {
      var s = Repo.session(id); if (!s) return;
      var before = s.studentRating;
      s.studentRating = rating; persist();
      CloudFunctions.onSessionRated(before, s);
    },
    messages: function (chatId) {
      return (db.chats[chatId] || []).slice().sort(function (a, b) { return a.timestampMillis - b.timestampMillis; });
    },
    sendMessage: function (chatId, senderEmail, text) {
      if (!db.chats[chatId]) db.chats[chatId] = [];
      var msg = { id: uid('m'), senderEmail: senderEmail, text: text, timestampMillis: Date.now() };
      db.chats[chatId].push(msg); persist();
      CloudFunctions.onChatMessageCreated(chatId, msg);
    }
  };

  // ── Cloud Functions (functions/src/index.ts) simulated client-side ───────
  // FCM pushes become Android-style heads-up notifications. Pushes for a user
  // who is not signed in are queued and shown when that user logs in.
  function push(email, title, body) {
    if (S.me === email) { showHeadsUp(title, body); return; }
    if (!db.notifications[email]) db.notifications[email] = [];
    db.notifications[email].push({ title: title, body: body, ts: Date.now() });
    persist();
  }
  var CloudFunctions = {
    onSessionRequestCreated: function (s) {
      push(s.tutorEmail, 'New session request', (s.studentName || 'A student') + ' requested a session.');
    },
    onSessionRequestStatusChanged: function (before, s) {
      if (before === s.status) return;
      if (s.status !== 'accepted' && s.status !== 'declined') return;
      push(s.studentEmail, 'Session ' + s.status, (s.tutorName || 'Your tutor') + ' ' + s.status + ' your session request.');
    },
    onChatMessageCreated: function (chatId, msg) {
      var s = Repo.session(chatId); if (!s) return;
      var fromStudent = msg.senderEmail === s.studentEmail;
      var recipient = fromStudent ? s.tutorEmail : s.studentEmail;
      var senderName = fromStudent ? (s.studentName || 'Student') : (s.tutorName || 'Tutor');
      var preview = msg.text.length > 60 ? msg.text.substring(0, 60) + '…' : msg.text;
      push(recipient, 'New message from ' + senderName, preview);
    },
    onSessionRated: function (before, s) {
      if (before === s.studentRating || s.studentRating == null) return;
      var ratings = db.sessions.filter(function (x) {
        return x.tutorEmail === s.tutorEmail && x.status === 'accepted' && x.studentRating != null && x.studentRating > 0;
      }).map(function (x) { return x.studentRating; });
      if (!ratings.length) return;
      var avg = ratings.reduce(function (a, b) { return a + b; }, 0) / ratings.length;
      var t = db.users[s.tutorEmail];
      if (t) { t.rating = Math.round(avg * 10) / 10; persist(); }
    }
  };

  // ── Demo-only counterpart simulation (so a single visitor can see both sides)
  var CANNED_TUTOR = ['Thanks for your message! I will prepare some material for you.',
    'Sounds good, see you at our session!', 'Great question, let us cover that in detail next time.'];
  var CANNED_STUDENT = ['Thank you!', 'Great, see you then!', 'Okay, I will prepare my questions.'];
  function simulatePartnerReply(chatId, myEmail) {
    var s = Repo.session(chatId); if (!s) return;
    var partner = myEmail === s.studentEmail ? s.tutorEmail : s.studentEmail;
    var pool = partner === s.tutorEmail ? CANNED_TUTOR : CANNED_STUDENT;
    setTimeout(function () { S.typing[chatId] = true; rerenderIfLoggedIn(); }, 700);
    setTimeout(function () {
      S.typing[chatId] = false;
      Repo.sendMessage(chatId, partner, pool[Math.floor(Math.random() * pool.length)]);
      rerenderIfLoggedIn();
    }, 2600);
  }
  function simulateTutorDecision(sessionId) {
    // Requests to the demo tutor account stay pending so they can be accepted
    // by logging in as that tutor. Other (fictional) tutors auto-accept.
    var s = Repo.session(sessionId);
    if (!s || s.tutorEmail === DEMO_TUTOR) return;
    // Remember the pending decision, so a reload does not leave the request pending forever.
    if (!s.autoAccept) { s.autoAccept = true; persist(); }
    setTimeout(function () {
      var cur = Repo.session(sessionId);
      if (cur && cur.status === 'pending') {
        Repo.updateSessionStatus(sessionId, 'accepted');
        rerenderIfLoggedIn();
      }
    }, Math.max(800, (s.createdAt || 0) + 6000 - Date.now()));
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  UI state + navigation (TutorFinderNavHost.kt)
  // ═════════════════════════════════════════════════════════════════════════
  var S = { route: 'splash', stack: [], ui: {}, me: null, dialog: null, typing: {} };

  function me() { return S.me ? db.users[S.me] : null; }

  function initRoute(route) {
    var u = me();
    switch (route) {
      case 'login':
        return { isSignIn: true, showAuth: false, email: '', pw: '', remember: false, regEmail: '', regPw: '', regConfirm: '', role: '', loading: false };
      case 'registration_page':
        return { name: '', subjects: [], levels: [], prefs: [], bio: '', price: '' };
      case 'student_registration_page':
        return { name: '', subjects: [], levels: [] };

      case 'calendar': {
        var now = new Date();
        var selected = (u && u.selectedDates || []).filter(function (k) { return k >= dateKeyOf(now); });
        var availability = {};
        selected.forEach(function (k) { availability[k] = clone(u.availability[k] || {}); });
        return { year: now.getFullYear(), month: now.getMonth(), selectedDates: selected, availability: availability, dayKey: null };
      }
      case 'main':
        return {
          tab: 0, showProfile: false, chat: null, scheduling: null, upcoming: true,
          filter: 'NONE', subjectFilter: null, dateFilter: null, monthOffset: 0,
          booking: null, tp: null, sp: null
        };
      default:
        return {};
    }
  }
  function navigate(route, mode) {
    if (mode === 'push') S.stack.push(S.route);
    else S.stack = [];
    S.route = route;
    S.ui[route] = initRoute(route);
    S.dialog = null;
    render();
  }
  function navigateUp() {
    if (!S.stack.length) { navigate(S.me ? 'main' : 'login'); return; }
    S.route = S.stack.pop();
    if (!S.ui[S.route]) S.ui[S.route] = initRoute(S.route);
    render();
  }
  function setSession(email, remember) {
    S.me = email;
    if (remember) storageSet(SESSION_KEY, email); else storageRemove(SESSION_KEY);
  }
  function enterDemo(email) {
    headsToken++;
    headsQueue = [];
    headsBusy = false;
    $('#heads').innerHTML = '';
    A.dismissSnack();
    setSession(email, true);
    navigate('main');
    if (email === DEMO_STUDENT) { S.ui.main.tab = 1; render(); }
    flushNotifications();
  }
  function logout() {
    S.me = null; S.typing = {};
    storageRemove(SESSION_KEY);
    S.ui = {};
    navigate('login');
  }
  function flushNotifications() {
    var list = (db.notifications[S.me] || []).slice(-3);
    delete db.notifications[S.me]; persist();
    var recipient = S.me;
    list.forEach(function (n, i) { setTimeout(function () {
      if (S.me === recipient) showHeadsUp(n.title, n.body);
    }, 500 + i * 300); });
  }
  function rerenderIfLoggedIn() { if (S.me && S.route === 'main') render(); }

  // ═════════════════════════════════════════════════════════════════════════
  //  UI components
  // ═════════════════════════════════════════════════════════════════════════
  function stars(rating, size) {
    size = size || 14;
    var f = Math.floor(rating || 0), h = '<span class="stars">';
    for (var i = 0; i < 5; i++) h += icon(i < f ? 'star' : 'starBorder', size, '#FFC107');
    return h + '</span>';
  }
  function avatar(size, photo, name) {
    size = size || 44;
    var initials = String(name || '').trim().split(/\s+/).slice(0, 2).map(function (part) { return part.charAt(0).toUpperCase(); }).join('');
    return '<div class="avatar" aria-hidden="true" style="width:' + size + 'px;height:' + size + 'px;font-size:' + Math.floor(size / 3) + 'px">' +
      (photo ? '<img src="' + esc(photo) + '" alt="">' : initials ? esc(initials) : icon('person', Math.floor(size / 2))) + '</div>';
  }
  function pickableAvatar(size, photo, target) {
    return '<label class="avatar" title="Change photo" style="width:' + size + 'px;height:' + size + 'px;font-size:' + Math.floor(size / 3) + 'px">' +
      (photo ? '<img src="' + esc(photo) + '" alt="Profile photo">' : '?') +
      '<input type="file" accept="image/*" data-file="' + target + '" aria-label="Pick profile photo"></label>';
  }
  function card(inner) { return '<div class="dcard">' + inner + '</div>'; }
  function emptyHint(t) { return '<div class="empty-hint">' + esc(t) + '</div>'; }
  function attrs(o) {
    var s = '';
    Object.keys(o || {}).forEach(function (k) { s += ' data-' + k + '="' + esc(o[k]) + '"'; });
    return s;
  }
  function chipRow(options, isSel, act, extra, cls) {
    return '<div class="chip-row">' + options.map(function (o) {
      var active = Boolean(isSel(o));
      return '<button class="chip ' + (cls || '') + (active ? ' on' : '') + '" aria-pressed="' + active + '" data-act="' + act + '" data-v="' + esc(o) + '"' + attrs(extra) + '>' + esc(o) + '</button>';
    }).join('') + '</div>';
  }
  function studentLevels(levels, action, cls) {
    return '<div class="stack-8" role="group" aria-labelledby="school-levels" aria-describedby="levels-hint">' +
      '<div class="title-small" id="school-levels">School levels</div>' +
      '<div class="body-small muted-70" id="levels-hint">Select one or more.</div>' +
      chipRow(STUDENT_LEVELS, function (o) { return levels.indexOf(o) >= 0; }, action, null, cls) + '</div>';
  }
  function pillTabRow(tabs, sel, act) {
    return '<div class="pill-row">' + tabs.map(function (t, i) {
      return '<button class="pill' + (i === sel ? ' on' : '') + '" aria-pressed="' + (i === sel) + '" data-act="' + act + '" data-i="' + i + '">' + esc(t) + '</button>';
    }).join('') + '</div>';
  }
  function subTab(label, sel, act, v) {
    return '<button class="pill h36' + (sel ? ' on' : '') + '" data-act="' + act + '" data-v="' + v + '">' + esc(label) + '</button>';
  }
  function checkbox(checked, disabled, act, data, label) {
    return '<button class="cb' + (checked ? ' on' : '') + '" role="checkbox" aria-checked="' + !!checked + '"' +
      (label ? ' aria-label="' + esc(label) + '"' : '') + (disabled ? ' disabled' : '') +
      ' data-act="' + act + '"' + attrs(data) + '><i>' + (checked ? icon('check', 16, '#fff') : '') + '</i></button>';
  }
  function spinner(big) { return '<div class="spinner' + (big ? ' big' : '') + '"></div>'; }

  // Studentcomponents.kt → MonthCalendar
  function monthCalendar(o) {
    var dim = daysInMonth(o.year, o.month0), start = mondayOffset(o.year, o.month0);
    var h = '<div class="month-head">' +
      (o.prevAct ? '<button class="icon-btn sm" data-act="' + o.prevAct + '" aria-label="Previous month">' + icon('left', 22) + '</button>' : '<span style="width:28px"></span>') +
      '<span class="title-small">' + esc(MONTHS[o.month0] + ' ' + o.year) + '</span>' +
      (o.nextAct ? '<button class="icon-btn sm" data-act="' + o.nextAct + '" aria-label="Next month">' + icon('right', 22) + '</button>' : '<span style="width:28px"></span>') +
      '</div><div class="sp8"></div><div class="cal-grid">';
    DAY_HEADERS.forEach(function (d) { h += '<div class="cal-wd">' + d + '</div>'; });
    var cells = Math.ceil((start + dim) / 7) * 7;
    for (var c = 0; c < cells; c++) {
      var day = c - start + 1;
      if (day < 1 || day > dim) { h += '<div class="cal-cell"></div>'; continue; }
      var sel = day === o.selectedDay, avail = !!o.available[day], past = o.isPast ? o.isPast(day) : false;
      var clickable = !past && (avail || o.allClickable);
      var cls = 'cal-day' + (sel ? ' sel' : past ? ' past' : avail ? ' avail' : ' free');
      h += '<div class="cal-cell"><button class="' + cls + '" aria-label="' + dateLabel.format(new Date(o.year, o.month0, day)) +
        '" aria-pressed="' + sel + '"' + (clickable ? '' : ' disabled') +
        ' data-act="' + o.dayAct + '" data-day="' + day + '">' + day + '</button></div>';
    }
    return h + '</div>';
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  Screens
  // ═════════════════════════════════════════════════════════════════════════
  var SCREENS = {};

  SCREENS.splash = function () {
    return '<div class="center-fill">' + spinner(true) + '</div>';
  };

  // ── LoginScreen.kt ──────────────────────────────────────────────────────

  SCREENS.login = function () {
    var L = S.ui.login;
    function field(label, bind, value, placeholder, type) {
      var id = 'auth-' + bind.split('.').pop();
      var autocomplete = type === 'email' ? 'username' : L.isSignIn ? 'current-password' : 'new-password';
      return '<div class="stack-6"><label class="field-label" for="' + id + '">' + label + '</label>' +
        '<input class="tf" id="' + id + '" type="' + type + '" data-bind="' + bind + '" value="' + esc(value) +
        '" placeholder="' + placeholder + '" autocomplete="' + autocomplete + '" data-enter="' +
        (L.isSignIn ? 'doLogin' : 'doRegister') + '"></div>';
    }
    var h = '<div class="scroll"><div class="login">' +
      '<section class="welcome"><h1 class="headline-large">Find your next tutor.</h1>' +
      '<p>Discover tutors by subject and availability, request a lesson and keep the conversation in one place.</p>' +
      '<p class="privacy-note">This browser demo uses fictional profiles. Changes are saved on this device.</p></section>' +
      '<section class="auth-card role-card stack-16"><h2 class="title-large">Try TutorFinder</h2>' +
      '<button class="role-choice" data-act="demoEnter" data-v="student"><strong>Continue as student</strong><small>Find tutors and request a lesson</small><span aria-hidden="true">→</span></button>' +
      '<button class="role-choice" data-act="demoEnter" data-v="tutor"><strong>Continue as tutor</strong><small>Review requests and manage available hours</small><span aria-hidden="true">→</span></button>' +
      '<details class="auth-options"' + (L.showAuth ? ' open' : '') + '><summary>Local demo account</summary>' +
      '<div class="stack-16"><div class="row gap-8">' +
      pillTabRow(['Sign in', 'Create account'], L.isSignIn ? 0 : 1, 'authTab') + '</div>';
    if (L.isSignIn) {
      h += field('Email', 'ui.login.email', L.email, 'you@example.com', 'email') +
        field('Password', 'ui.login.pw', L.pw, 'Enter your demo password', 'password') +
        '<div class="remember">' + checkbox(L.remember, false, 'toggleRemember', {}, 'Remember this account') +
        '<span>Remember this account</span></div>' +
        '<button class="btn block tall" data-act="doLogin"' + (L.loading ? ' disabled' : '') + '>' +
        (L.loading ? spinner(false) : 'Sign in') + '</button>';
    } else {
      h += field('Email', 'ui.login.regEmail', L.regEmail, 'you@example.com', 'email') +
        field('Password', 'ui.login.regPw', L.regPw, 'At least 6 characters', 'password') +
        field('Confirm password', 'ui.login.regConfirm', L.regConfirm, 'Repeat the password', 'password') +
        '<div class="stack-8"><div class="field-label">Role</div>' +
        chipRow(['Learn', 'Teach'], function (v) { return L.role === v; }, 'pickRole') + '</div>' +
        '<button class="btn block tall" data-act="doRegister"' + (L.loading ? ' disabled' : '') + '>' +
        (L.loading ? spinner(false) : 'Create account') + '</button>';
    }
    return h + '</div></details><button class="btn-text reset-data" data-act="confirmReset">Reset demo data</button></section></div></div>';
  };

  // ── StudentregistrationPageScreen.kt ────────────────────────────────────
  SCREENS.student_registration_page = function () {
    var R = S.ui.student_registration_page;
    return '<div class="scroll"><div style="padding:16px 24px 24px"><div class="auth-card stack-8">' +
      '<h2 class="title-large">Student Profile</h2><div class="sp4"></div>' +
      '<div class="field-label">Name</div>' +
      '<input class="tf" data-bind="ui.student_registration_page.name" value="' + esc(R.name) + '" placeholder="Maria">' +
      '<div class="sp4"></div><div class="field-label">Subjects that I want to learn</div>' +
      chipRow(ALL_SUBJECTS, function (o) { return R.subjects.indexOf(o) >= 0; }, 'srToggle', { f: 'subjects' }) +
      '<div class="sp4"></div>' + studentLevels(R.levels, 'srLevel') +
      '<div class="sp12"></div><button class="btn block tall" style="font-weight:600" data-act="srSave">Save &amp; Continue</button>' +
      '<button class="btn-text" style="width:100%;color:var(--text-50)" data-act="regBack">Back</button>' +
      '</div></div></div>';
  };

  // ── TutorRegistrationPageScreen.kt ──────────────────────────────────────
  SCREENS.registration_page = function () {
    var R = S.ui.registration_page;
    function sel(list) { return function (o) { return list.indexOf(o) >= 0; }; }
    return '<div class="scroll"><div style="padding:16px 24px 24px"><div class="auth-card stack-8">' +
      '<h2 class="title-large">Tutor Profile</h2><div class="sp4"></div>' +
      '<div class="field-label">Name</div>' +
      '<input class="tf" data-bind="ui.registration_page.name" value="' + esc(R.name) + '" placeholder="Stephan">' +
      '<div class="sp4"></div><div class="field-label">Subjects that I can teach</div>' +
      chipRow(ALL_SUBJECTS, sel(R.subjects), 'trToggle', { f: 'subjects' }) +
      '<div class="sp4"></div><div class="field-label">School levels I want to teach</div>' +
      chipRow(TUTOR_LEVELS, sel(R.levels), 'trToggle', { f: 'levels' }) +
      '<div class="sp4"></div><div class="field-label">Teaching preference</div>' +
      chipRow(PREFERENCES, sel(R.prefs), 'trToggle', { f: 'prefs' }) +
      '<div class="sp4"></div><div class="field-label">About me</div>' +
      '<textarea class="ta" rows="4" data-bind="ui.registration_page.bio" placeholder="Describe yourself...">' + esc(R.bio) + '</textarea>' +
      '<div class="sp4"></div><div class="field-label">Your price (€/hr)</div>' +
      '<input class="tf" inputmode="numeric" data-bind="ui.registration_page.price" value="' + esc(R.price) + '" placeholder="e.g. 10">' +
      '<div class="sp12"></div><button class="btn block tall" style="font-weight:600" data-act="trSave">Save &amp; Continue</button>' +
      '<button class="btn-text" style="width:100%;color:var(--text-50)" data-act="regBack">Back</button>' +
      '</div></div></div>';
  };

  // ── CalendarScreen.kt ───────────────────────────────────────────────────

  SCREENS.calendar = function () {
    var C = S.ui.calendar;
    var current = new Date();
    var available = {};
    C.selectedDates.forEach(function (key) {
      var d = decodeDate(key);
      if (d.getFullYear() === C.year && d.getMonth() === C.month) {
        if (Object.values(C.availability[key] || {}).some(Boolean)) available[d.getDate()] = true;
      }
    });
    var h = '<div class="scroll"><div class="pad-list stack-16 calendar-editor">' +
      '<h1 class="headline-small">Teaching availability</h1>' +
      '<div class="dcard calendar-card stack-12"><div class="body-medium">Pick a date and select the hours you can teach.</div>' +
      monthCalendar({
        year: C.year, month0: C.month, available: available, allClickable: true,
        selectedDay: C.dayKey && +C.dayKey.slice(-2),
        isPast: function (d) { return dateKey(C.year, C.month, d) < dateKeyOf(current); },
        dayAct: 'calDay', prevAct: C.year > current.getFullYear() || C.month > current.getMonth() ? 'calPrev' : null,
        nextAct: 'calNext'
      }) + '</div>';
    if (C.dayKey) {
      var times = C.availability[C.dayKey] || {};
      h += card('<div class="title-medium">' + dateLabel.format(decodeDate(C.dayKey)) + '</div><div class="sp10"></div>' +
        '<div class="slot-grid">' + TIME_SLOTS.map(function (s) {
          var active = Boolean(times[s]);
          return '<button class="chip' + (active ? ' on' : '') + '" aria-pressed="' + active + '" data-act="calSlot" data-s="' +
            s + '"' + (isSessionPast(C.dayKey, s) ? ' disabled' : '') + '>' + s + '</button>';
        }).join('') + '</div>' +
        (C.selectedDates.indexOf(C.dayKey) >= 0 ? '<button class="btn-text reset-data" data-act="calClear">Clear hours for this day</button>' : ''));
    }
    return h + '<div class="row gap-8"><button class="btn grow" data-act="calSave">Save availability</button>' +
      '<button class="btn-outline grow" data-act="calCancel">' + (S.stack.includes('main') ? 'Cancel' : 'Skip for now') +
      '</button></div></div></div>';
  };

  // ── MainScreen.kt → Student / Tutor dashboard ───────────────────────────
  SCREENS.main = function () {
    var u = me();
    if (!u) return SCREENS.splash();
    return u.role === 'Teach' ? tutorDashboard(u) : studentDashboard(u);
  };

  // ─── StudentDashboard.kt ───
  function studentDashboard(u) {
    var M = S.ui.main;
    var title = M.showProfile ? 'Student Profile' : 'Student Dashboard';
    var h = '<div class="dash-head"><h1 class="headline-small">' + title + '</h1>' +
      '<button class="icon-btn tinted" data-act="openProfile" aria-label="Profile">' + icon('person') + '</button></div>';
    if (!M.showProfile) h += '<div class="dash-tabs">' + pillTabRow(['Overview', 'Tutors', 'Messages'], M.tab, 'tab') + '</div>';
    if (M.showProfile) return h + studentProfileTab(u);
    if (M.tab === 0) return h + studentOverviewTab(u);
    if (M.tab === 1) return h + (M.scheduling ? bookingScreen(u, db.users[M.scheduling]) : studentTutorsTab(u));
    var s = M.chat && Repo.session(M.chat);
    return h + (s ? chatThread(s, s.tutorName, u.email) : messagesTab(u, false));
  }

  function studentOverviewTab(u) {
    var M = S.ui.main, all = Repo.activeForStudent(u.email);
    var upcoming = all.filter(function (s) { return s.status === 'accepted' && !isSessionPast(s.dateKey, s.timeSlot); });
    var past = all.filter(function (s) { return s.status === 'accepted' && isSessionPast(s.dateKey, s.timeSlot); });
    var pending = all.filter(function (s) { return s.status === 'pending'; });
    var declined = Repo.byStudentStatus(u.email, 'declined');
    function row(s, feedback) {
      return '<div class="item-row"><div class="grow"><div class="body-medium semibold">' + esc(s.tutorName || s.tutorEmail) + '</div>' +
        '<div class="body-small muted-55">' + esc(formatSessionDateTime(s.dateKey, s.timeSlot)) + '</div>' +
        (s.studentRating != null ? '<div>' + stars(s.studentRating) + '</div>' : '') + '</div>' +
        (feedback ? '<button class="btn-text" style="font-size:11px" data-act="rate" data-id="' + s.id + '">' +
          (s.studentRating != null ? 'Edit Rating' : 'Give Feedback') + '</button>' : '') + '</div>';
    }
    var list = M.upcoming
      ? (upcoming.length ? upcoming.map(function (s) { return row(s, false); }).join('') : emptyHint('No upcoming sessions'))
      : (past.length ? past.map(function (s) { return row(s, true); }).join('') : emptyHint('No past sessions'));
    return '<div class="scroll"><div class="pad-list stack-12">' +
      card('<div class="pill-row">' + subTab('Upcoming', M.upcoming, 'subTab', '1') + subTab('Past', !M.upcoming, 'subTab', '0') + '</div><div class="sp12"></div>' + list) +
      card('<div class="title-small">Requested Sessions</div><div class="sp8"></div>' +
        (pending.length ? pending.map(function (s) {
          return '<div class="item-row"><div class="grow"><div class="body-medium semibold">' + esc(s.tutorName || s.tutorEmail) + '</div>' +
            '<div class="body-small muted-55">' + esc(formatSessionDateTime(s.dateKey, s.timeSlot)) + '</div></div>' +
            '<span class="status-chip">Pending</span></div>';
        }).join('') : emptyHint('No pending requests'))) +
      (declined.length ? card('<div class="title-small">Declined requests</div>' + declined.map(function (s) {
        return row(s, false);
      }).join('')) : '') +
      '</div></div>';
  }


  function studentTutorsTab(u) {
    var M = S.ui.main;
    var all = Repo.tutors().filter(function (t) { return t.name.trim() && t.subjects.length; });
    var query = (M.tutorQuery || '').trim().toLowerCase();
    var filtered = all.filter(function (t) {
      var matchQuery = !query || [t.name].concat(t.subjects).join(' ').toLowerCase().includes(query);
      var matchSubject = !M.subjectFilter || t.subjects.indexOf(M.subjectFilter) >= 0;
      return matchQuery && matchSubject && (!M.dateFilter || Repo.freeSlots(u, t, M.dateFilter).length);
    });
    var f = '<div class="tutor-filter"><label class="grow"><input class="tf" type="search" aria-label="Search tutors" ' +
      'placeholder="Search by name or subject" data-bind="ui.main.tutorQuery" data-after="refreshTutors" value="' + esc(M.tutorQuery || '') + '"></label>' +
      '<button class="chip' + (M.filter === 'SUBJECT' ? ' on' : '') + '" aria-expanded="' + (M.filter === 'SUBJECT') +
      '" data-act="filterMode" data-v="SUBJECT">Subject</button>' +
      '<button class="chip' + (M.filter === 'DATE' ? ' on' : '') + '" aria-expanded="' + (M.filter === 'DATE') +
      '" data-act="filterMode" data-v="DATE">Date</button></div>';
    if (M.filter === 'SUBJECT') {
      f += '<div class="sp10"></div>' + chipRow(ALL_SUBJECTS, function (o) { return o === M.subjectFilter; }, 'subjectFilter', null, 'grey');
    }
    if (M.filter === 'DATE') {
      var base = new Date();
      base.setDate(1);
      base.setMonth(base.getMonth() + M.monthOffset);
      var y = base.getFullYear(), m0 = base.getMonth();
      var keyPrefix = dateKey(y, m0, 1).slice(0, 8);
      var selDay = M.dateFilter && M.dateFilter.startsWith(keyPrefix) ? +M.dateFilter.slice(-2) : null;
      f += '<div class="calendar-card"><div class="sp10"></div>' + monthCalendar({
        year: y, month0: m0, selectedDay: selDay, available: {}, allClickable: true,
        isPast: function (d) { return dateKey(y, m0, d) < dateKeyOf(new Date()); },
        dayAct: 'dateFilter', prevAct: M.monthOffset > 0 ? 'filterPrev' : null, nextAct: 'filterNext'
      }) + '</div>';
    }
    var selected = [M.subjectFilter, M.dateFilter && dateLabel.format(decodeDate(M.dateFilter))].filter(Boolean);
    if (selected.length) {
      f += '<div class="row gap-8"><span class="body-small muted-70">' + esc(selected.join(' · ')) +
        '</span><button class="btn-text" data-act="clearFilters">Clear filters</button></div>';
    }
    var list = filtered.map(function (t) {
      var bio = t.bio ? '<p class="body-small muted-70">' + esc(t.bio) + '</p>' : '';
      return '<article class="dcard tutor-card"><div class="row gap-12">' + avatar(48, t.photoUri, t.name) +
        '<div class="grow"><h3 class="title-medium" style="margin:0">' + esc(t.name) + '</h3>' +
        '<div class="body-small muted-70">' + esc(t.subjects.join(' · ')) + '</div></div></div>' +
        '<div class="tutor-meta">' + (t.rating ? '<span aria-label="Rating ' + esc(t.rating) + ' out of 5">★ ' + esc(t.rating.toFixed(1)) + '</span>' : '') +
        (t.price ? '<span class="tutor-price">€' + esc(t.price) + ' / hour</span>' : '') +
        (t.preferences ? '<span>' + esc(t.preferences) + '</span>' : '') + '</div>' + bio +
        '<button class="btn" data-act="viewSchedule" data-email="' + esc(t.email) + '" aria-label="View availability for ' +
        esc(t.name) + '">View availability</button></article>';
    }).join('');
    return '<div class="scroll"><div class="pad-list stack-12">' + card(f) + '<div class="tutor-results">' +
      '<h2 class="title-medium" style="margin:0">Tutors</h2><span class="body-small muted-70" role="status">' +
      filtered.length + (filtered.length === 1 ? ' tutor' : ' tutors') + '</span></div>' +
      (list ? '<div class="discovery-grid">' + list + '</div>' : card(emptyHint('No tutors match. Try a different subject, date or name.'))) + '</div></div>';
  }

  // Studenttutorstab.kt → TutorScheduleBookingScreen

  function bookingScreen(u, t) {
    if (!t) return studentTutorsTab(u);
    var B = S.ui.main.booking;
    var today = new Date(), y = B.year, m0 = B.month0;
    var available = {};
    for (var day = 1; day <= daysInMonth(y, m0); day++) {
      if (Repo.freeSlots(u, t, dateKey(y, m0, day)).length) available[day] = true;
    }
    var selectedKey = B.day && dateKey(y, m0, B.day);
    var slots = selectedKey ? Repo.freeSlots(u, t, selectedKey) : [];
    var h = '<div class="scroll"><div class="pad-list booking-grid">' +
      card('<div class="row gap-12">' + avatar(56, t.photoUri, t.name) + '<div class="grow"><div class="title-medium">' +
        esc(t.name) + '</div><div class="body-small muted-70">' + esc(t.subjects.join(' · ')) + '</div>' +
        (t.price ? '<div class="body-small c-primary semibold">€' + esc(t.price) + ' / hour</div>' : '') + '</div>' +
        '<button class="btn-text" data-act="bookCancel">Back to tutors</button></div>') +
      '<div class="dcard calendar-card stack-12"><div class="title-medium">Choose a day</div>' +
      monthCalendar({
        year: y, month0: m0, selectedDay: B.day, available: available,
        isPast: function (d) { return dateKey(y, m0, d) < dateKeyOf(today); },
        dayAct: 'bookDay', prevAct: y > today.getFullYear() || m0 > today.getMonth() ? 'bookPrev' : null, nextAct: 'bookNext'
      }) + (Object.keys(available).length ? '' : emptyHint('No openings this month')) + '</div>';
    h += '<div class="dcard stack-12"><div class="title-medium">Request a lesson</div>';
    if (selectedKey) {
      h += '<div class="body-small muted-70">' + dateLabel.format(decodeDate(selectedKey)) + '</div>' +
        (slots.length ? '<div class="slot-grid">' + slots.map(function (s) {
          var active = B.slot === s;
          return '<button class="chip' + (active ? ' on' : '') + '" aria-pressed="' + active + '" data-act="bookSlot" data-s="' + s + '">' + s + '</button>';
        }).join('') + '</div>' : emptyHint('No available times on this day'));
    } else h += emptyHint('Select an available day to see times.');
    h += '<label class="field-label" for="bookingMessage">Message (optional)</label>' +
      '<textarea class="ta" id="bookingMessage" maxlength="1000" rows="3" data-bind="ui.main.booking.message" placeholder="What would you like help with?">' +
      esc(B.message) + '</textarea><button class="btn" data-act="bookSubmit"' +
      (B.slot && slots.indexOf(B.slot) >= 0 ? '' : ' disabled') + '>Send lesson request</button></div></div></div>';
    return h;
  }

  // ─── Chatscreens.kt ───
  function messagesTab(u, isTutor) {
    var sessions = isTutor ? Repo.activeForTutor(u.email) : Repo.activeForStudent(u.email);
    function activity(s) {
      var latest = Repo.messages(s.id).at(-1);
      return latest ? latest.timestampMillis : s.createdAt;
    }
    sessions.sort(function (a, b) { return activity(b) - activity(a); });
    var body = sessions.length ? sessions.map(function (s) {
      var name = isTutor ? (s.studentName || s.studentEmail) : (s.tutorName || s.tutorEmail);
      var sub = s.dateKey + ' · ' + s.timeSlot + (s.status === 'pending' ? '  •  Pending' : '');
      var partner = db.users[isTutor ? s.studentEmail : s.tutorEmail];
      var r = '<div class="item-row p8" style="gap:0">' + avatar(44, partner && partner.photoUri, name) +
        '<div class="grow" style="margin-left:12px"><div class="body-medium semibold">' + esc(name) + '</div>' +
        '<div class="body-small muted-50">' + esc(sub) + '</div></div>' +
        '<button class="btn-text" style="font-size:12px" data-act="openChat" data-id="' + s.id + '" aria-label="Open chat with ' + esc(name) + '">Open</button>' +
        '<button class="icon-btn" data-act="askDelete" data-id="' + s.id + '" aria-label="Hide chat with ' + esc(name) + '" style="color:var(--red-dark)">' + icon('del') + '</button></div>';
      if (isTutor && s.status === 'pending') {
        r += '<div class="row gap-8" style="padding:0 0 4px 56px">' +
          '<button class="btn small r6" data-act="accept" data-id="' + s.id + '">Accept</button>' +
          '<button class="btn-outline red" style="min-height:30px;padding:0 12px;font-size:11px;border-radius:6px" data-act="decline" data-id="' + s.id + '">Decline</button></div>';
      }
      return r;
    }).join('') : emptyHint(isTutor ? 'No sessions yet' : 'No sessions yet — send a request to start chatting');
    return '<div class="scroll"><div class="pad-list stack-12">' + card('<div class="title-small">Chats</div><div class="sp8"></div>' + body) + '</div></div>';
  }

  function chatThread(s, partnerName, myEmail) {
    var msgs = Repo.messages(s.id);
    var h = '<div class="chat-wrap"><div class="chat-head"><button class="icon-btn" data-act="closeChat" aria-label="Back">' + icon('back') + '</button>' +
      '<span style="width:4px"></span>' + avatar(36, null, partnerName) + '<span style="width:8px"></span>' +
      '<span class="body-medium semibold">' + esc(partnerName || '—') + '</span></div><div class="msgs" id="msgs">';
    msgs.forEach(function (m) {
      var mine = m.senderEmail === myEmail;
      h += '<div class="bubble-row' + (mine ? ' mine' : '') + '"><div class="bubble-col"><div class="bubble">' + esc(m.text) + '</div>' +
        (m.timestampMillis > 0 ? '<div class="bubble-time">' + hhmm(m.timestampMillis) + '</div>' : '') + '</div></div>';
    });
    if (S.typing[s.id]) h += '<div class="typing">' + esc(partnerName) + ' is typing…</div>';
    h += '<div style="height:4px;flex:none"></div></div><div class="chat-input">' +
      '<input class="tf" style="height:52px" aria-label="Message" maxlength="1000" data-bind="ui.main.draft" data-enter="sendMsg" value="' + esc(S.ui.main.draft || '') + '" placeholder="Message">' +
      '<button class="icon-btn send" data-act="sendMsg" aria-label="Send">' + icon('send', 22) + '</button></div></div>';
    return h;
  }

  // ─── Student profile (StudentDashboard.kt → StudentProfileTab) ───
  function studentProfileTab(u) {
    var M = S.ui.main;
    if (!M.sp) M.sp = { subjects: u.subjects.slice(), levels: u.schoolLevel.slice(), photo: u.photoUri || null };
    var P = M.sp;
    var has = !sameSet(P.subjects, u.subjects) || !sameSet(P.levels, u.schoolLevel) || P.photo !== (u.photoUri || null);
    return '<div class="scroll"><div class="stack-12" style="padding:0 16px">' +
      '<div class="row"><button class="icon-btn" data-act="closeProfile" aria-label="Back">' + icon('back') + '</button>' +
      '<span class="body-medium muted-70">Back to Dashboard</span></div>' +
      card('<div class="row gap-12">' + pickableAvatar(56, P.photo, 'sp') + '<div class="grow"><div class="title-medium">' + esc(u.name || '—') + '</div>' +
        '<div class="body-small muted-60">Mail address: ' + esc(u.email) + '</div></div></div><div class="sp12"></div>' +
        '<div class="row gap-8"><button class="btn green grow" style="min-height:32px;font-size:11px;font-weight:600" data-act="changePw">Change Password</button>' +
        '<button class="btn red grow" style="min-height:32px;font-size:11px;font-weight:600" data-act="deleteAcc">Delete Account</button></div>') +
      card('<div class="title-small">Topics</div><div class="sp10"></div>' +
        chipRow(ALL_SUBJECTS, function (o) { return P.subjects.indexOf(o) >= 0; }, 'spSubject', null, 'grey')) +
      card(studentLevels(P.levels, 'spLevel', 'grey')) +
      '<button class="btn block" style="min-height:48px;font-weight:600" data-act="spSave"' + (has && P.levels.length ? '' : ' disabled') + '>Save Settings</button>' +
      '<button class="btn-outline" style="width:100%;min-height:48px;font-weight:600" data-act="logout">Logout</button>' +
      '<div style="height:16px"></div></div></div>';
  }

  // ─── TutorDashboard.kt ───
  function tutorDashboard(u) {
    var M = S.ui.main;
    var title = M.tab === 2 ? 'Tutor Profile' : 'Tutor Dashboard';
    var h = '<div class="dash-head"><h1 class="headline-small">' + title + '</h1>' +
      '<button class="btn-outline" data-act="openCalendar">Availability</button></div>' +
      '<div class="dash-tabs">' + pillTabRow(['Overview', 'Messages', 'Profile'], M.tab, 'tab') + '</div>';
    if (M.tab === 0) return h + tutorOverviewTab(u);
    if (M.tab === 1) {
      var s = M.chat && Repo.session(M.chat);
      return h + (s ? chatThread(s, s.studentName, u.email) : messagesTab(u, true));
    }
    return h + tutorProfileTab(u);
  }

  function studentLine(email) {
    var st = db.users[email];
    var parts = [st && st.subjects[0] || '', st && st.schoolLevel.join(', ') || ''].filter(Boolean);
    return parts.length ? '<div class="body-small muted-70">' + esc(parts.join(' - ')) + '</div>' : '';
  }
  function tutorOverviewTab(u) {
    var M = S.ui.main;
    var pending = Repo.byTutorStatus(u.email, 'pending');
    var accepted = Repo.byTutorStatus(u.email, 'accepted');
    var list = accepted.filter(function (s) { return M.upcoming ? !isSessionPast(s.dateKey, s.timeSlot) : isSessionPast(s.dateKey, s.timeSlot); });
    function info(s) {
      var st = db.users[s.studentEmail];
      var requestNote = s.status === 'pending' && s.message
        ? '<p class="request-note body-small">' + esc(s.message) + '</p>'
        : '';
      return avatar(44, st && st.photoUri, s.studentName) + '<div class="grow"><div class="body-medium semibold">' + esc(s.studentName || s.studentEmail) + '</div>' +
        studentLine(s.studentEmail) + '<div class="body-small muted-55">' + esc(formatSessionDateTime(s.dateKey, s.timeSlot)) + '</div>' + requestNote + '</div>';
    }
    return '<div class="scroll"><div class="pad-list stack-12">' +
      card('<div class="pill-row">' + subTab('Upcoming Session', M.upcoming, 'subTab', '1') + subTab('Past Session', !M.upcoming, 'subTab', '0') +
        '</div><div class="sp12"></div>' +
        (list.length ? list.map(function (s) { return '<div class="item-row p8">' + info(s) + '</div>'; }).join('')
          : emptyHint(M.upcoming ? 'No upcoming sessions' : 'No past sessions'))) +
      card('<div class="title-small">Requested Sessions</div><div class="sp8"></div>' +
        (pending.length ? pending.map(function (s) {
          return '<div class="item-row">' + info(s) + '<div class="row gap-6">' +
            '<button class="btn small r6" style="padding:0 10px" data-act="accept" data-id="' + s.id + '">Accept</button>' +
            '<button class="btn-outline red" style="min-height:30px;padding:0 10px;font-size:11px;border-radius:6px" data-act="decline" data-id="' + s.id + '">Decline</button></div></div>';
        }).join('') : emptyHint('No session requests'))) +
      '</div></div>';
  }

  function tpHasChanges(u, P) {
    return !sameSet(P.subjects, u.subjects) || !sameSet(P.levels, u.schoolLevel) ||
      P.bio !== u.bio || P.price !== u.price || P.photo !== (u.photoUri || null);
  }
  function tutorProfileTab(u) {
    var M = S.ui.main;
    if (!M.tp) M.tp = { subjects: u.subjects.slice(), levels: u.schoolLevel.slice(), bio: u.bio, price: u.price, photo: u.photoUri || null, editingBio: false, editingPrice: false };
    var P = M.tp;
    var bio = P.editingBio
      ? '<textarea class="ta r10" rows="4" data-bind="ui.main.tp.bio" data-after="tpCheck" placeholder="Describe yourself...">' + esc(P.bio) + '</textarea>' +
        '<div class="sp8"></div><div style="text-align:right"><button class="btn" style="min-height:32px;font-size:12px" data-act="tpDone" data-v="bio">Done</button></div>'
      : (P.bio ? '<div class="body-small">' + esc(P.bio) + '</div>' : '<div class="body-small muted-50" style="opacity:.8">Tap "Edit Text" to add a description.</div>');
    var price = P.editingPrice
      ? '<div class="tf-suffix"><input class="tf r10" inputmode="numeric" data-bind="ui.main.tp.price" data-after="tpCheck" value="' + esc(P.price) + '" placeholder="e.g. 10"><span>€/hr</span></div>' +
        '<div class="sp8"></div><div style="text-align:right"><button class="btn" style="min-height:32px;font-size:12px" data-act="tpDone" data-v="price">Done</button></div>'
      : (P.price ? '<div class="body-medium c-primary semibold">' + esc(P.price) + ' €/hr</div>' : '<div class="body-small muted-50" style="opacity:.8">No price set yet.</div>');
    return '<div class="scroll"><div class="stack-12" style="padding:0 16px">' +
      card('<div class="row gap-12">' + pickableAvatar(56, P.photo, 'tp') + '<div class="grow"><div class="title-medium">' + esc(u.name || '—') + '</div>' +
        '<div class="body-small muted-60" style="overflow-wrap:anywhere">Mail address: ' + esc(u.email) + '</div>' +
        (u.rating > 0 ? '<div class="row gap-6">' + stars(u.rating) + '<span class="body-small muted-60">' + u.rating.toFixed(1) + '</span></div>' : '') +
        '</div><button class="btn-outline" style="min-height:32px;padding:0 10px;font-size:12px;border-radius:8px" data-act="openCalendar">Calendar</button></div>' +
        '<div class="sp12"></div><div class="row gap-8"><button class="btn green grow" style="min-height:32px;font-size:11px;font-weight:600" data-act="changePw">Change Password</button>' +
        '<button class="btn red grow" style="min-height:32px;font-size:11px;font-weight:600" data-act="deleteAcc">Delete Account</button></div>') +
      card('<div class="title-small">Subjects</div><div class="sp10"></div>' +
        chipRow(ALL_SUBJECTS, function (o) { return P.subjects.indexOf(o) >= 0; }, 'tpToggle', { f: 'subjects' }, 'grey')) +
      card('<div class="title-small">School levels</div><div class="sp10"></div>' +
        chipRow(TUTOR_LEVELS, function (o) { return P.levels.indexOf(o) >= 0; }, 'tpToggle', { f: 'levels' }, 'grey')) +
      card('<div class="row between"><span class="title-small">About me</span>' +
        (P.editingBio ? '' : '<button class="btn green flat" style="min-height:28px;padding:0 14px;font-size:11px;font-weight:600" data-act="tpEdit" data-v="bio">Edit Text</button>') +
        '</div><div class="sp8"></div>' + bio) +
      card('<div class="row between"><span class="title-small">Price</span>' +
        (P.editingPrice ? '' : '<button class="btn light c-primary" style="min-height:28px;padding:0 14px;font-size:11px" data-act="tpEdit" data-v="price">Edit</button>') +
        '</div><div class="sp8"></div>' + price) +
      '<button class="btn block" style="font-weight:600" id="tpSave" data-act="tpSave"' + (tpHasChanges(u, P) ? '' : ' disabled') + '>Save</button>' +
      '<button class="btn-outline" style="width:100%;min-height:48px;font-weight:600" data-act="logout">Logout</button>' +
      '<div style="height:16px"></div></div></div>';
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  Overlays: dialogs, snackbar, heads-up notifications
  // ═════════════════════════════════════════════════════════════════════════
  function renderDialog() {
    var el = $('#dialog'), d = S.dialog;
    if (!d) {
      if (el.open) el.close();
      el.replaceChildren();
      return;
    }
    var previousFocus = el.contains(document.activeElement) ? document.activeElement.dataset : null;
    var h = '';
    if (d.type === 'feedback') {
      var s = Repo.session(d.id);
      h += '<h3 id="dialogTitle">Rate ' + esc(s ? (s.tutorName || s.tutorEmail) : '') + '</h3><div class="row" style="gap:4px">';
      for (var i = 1; i <= 5; i++) {
        h += '<button class="star-btn" data-act="dlgStar" data-v="' + i + '" aria-label="' + i + (i === 1 ? ' star' : ' stars') +
          '" aria-pressed="' + (i === d.rating) + '">' + icon(i <= d.rating ? 'star' : 'starBorder', 28, '#FFC107') + '</button>';
      }
      h += '</div><div class="actions"><button class="btn-text" data-act="dlgClose">Cancel</button>' +
        '<button class="btn-text" data-act="dlgSubmitRating"' + (d.rating > 0 ? '' : ' disabled') + '>Submit</button></div>';
    } else if (d.type === 'delete') {
      h += '<h3 id="dialogTitle">Hide conversation</h3><p>Remove the chat with ' + esc(d.name) + ' from your message list?</p>' +
        '<div class="actions"><button class="btn-text" data-act="dlgClose">Cancel</button>' +
        '<button class="btn-text" style="color:var(--red-dark)" data-act="dlgDelete">Hide chat</button></div>';
    } else if (d.type === 'reset') {
      h += '<h3 id="dialogTitle">Reset demo data?</h3><p>This clears local demo accounts, lesson requests and messages created on this device.</p>' +
        '<div class="actions"><button class="btn-text" data-act="dlgClose">Cancel</button>' +
        '<button class="btn-text" style="color:var(--red-dark)" data-act="resetDemo">Reset demo data</button></div>';
    }
    el.innerHTML = h;
    if (!el.open) {
      el.querySelector('[data-act="dlgClose"]').setAttribute('autofocus', '');
      el.showModal();
    } else if (previousFocus) {
      var focus = Array.from(el.querySelectorAll('button')).find(function (button) {
        return button.dataset.act === previousFocus.act && button.dataset.v === previousFocus.v;
      });
      if (focus) focus.focus();
    }
  }

  var snackTimer = null;
  function showSnack(msg) {
    var el = $('#snackbar');
    el.innerHTML = '<div class="snackbar"><span>' + esc(msg) + '</span><button data-act="dismissSnack">Dismiss</button></div>';
    clearTimeout(snackTimer);
    snackTimer = setTimeout(function () { el.innerHTML = ''; }, 4000);
  }

  var headsQueue = [], headsBusy = false, headsToken = 0;
  function showHeadsUp(title, body) { headsQueue.push({ title: title, body: body }); nextHeads(); }
  function nextHeads() {
    if (headsBusy || !headsQueue.length) return;
    headsBusy = true;
    var n = headsQueue.shift(), el = $('#heads');
    el.innerHTML = '<div class="notif" data-act="dismissHeads"><div class="appicon">TF</div><div class="grow">' +
      '<div class="meta">TutorFinder · now</div><div class="t">' + esc(n.title) + '</div><div class="b">' + esc(n.body) + '</div></div></div>';
    var token = ++headsToken;
    setTimeout(function () { if (token === headsToken) hideHeads(); }, 3800);
  }
  function hideHeads() {
    var el = $('#heads'), n = el.firstChild;
    if (!n || !headsBusy || n.className.indexOf('out') >= 0) return;
    n.className = 'notif out';
    var token = headsToken;
    setTimeout(function () {
      if (token !== headsToken) return;
      el.innerHTML = ''; headsBusy = false; nextHeads();
    }, 250);
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  Render loop
  // ═════════════════════════════════════════════════════════════════════════
  var lastScrollKey = null;
  function scrollKey() {
    var M = S.ui.main || {};
    return S.route + '|' + (S.me || '') + '|' + (S.route === 'main' ? [M.tab, M.showProfile, M.chat, M.scheduling].join('|') : '');
  }
  function render() {
    var scr = $('#screen');
    var user = me();
    $('#accountName').textContent = user ? (user.name || user.email) : '';
    var switchRole = $('#switchRole');
    switchRole.hidden = S.me !== DEMO_STUDENT && S.me !== DEMO_TUTOR;
    switchRole.textContent = S.me === DEMO_STUDENT ? 'Try tutor view' : 'Try student view';
    var oldScroll = scr.querySelector('.scroll');
    var top = oldScroll ? oldScroll.scrollTop : 0;
    var ae = document.activeElement, focusBind = null, selS = null, selE = null;
    if (ae && scr.contains(ae) && ae.dataset && ae.dataset.bind) {
      focusBind = ae.dataset.bind;
      try { selS = ae.selectionStart; selE = ae.selectionEnd; } catch (e) { /* ignore */ }
    }
    var key = scrollKey();
    scr.innerHTML = SCREENS[S.route] ? SCREENS[S.route]() : '';
    var sc = scr.querySelector('.scroll');
    if (sc && key === lastScrollKey) sc.scrollTop = top;
    var msgs = scr.querySelector('#msgs');
    if (msgs) msgs.scrollTop = msgs.scrollHeight;
    if (focusBind) {
      var f = scr.querySelector('[data-bind="' + focusBind + '"]');
      if (f) { f.focus(); try { if (selS != null) f.setSelectionRange(selS, selE); } catch (e) { /* ignore */ } }
    } else if (ae && ae.matches('.chip[aria-pressed]') && key === lastScrollKey) {
      var chip = scr.querySelector('.chip[data-act="' + ae.dataset.act + '"][data-v="' + ae.dataset.v + '"]');
      if (chip) chip.focus({ preventScroll: true });
    }
    lastScrollKey = key;
    renderDialog();
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  Actions
  // ═════════════════════════════════════════════════════════════════════════
  function toggleIn(list, v) { var i = list.indexOf(v); if (i >= 0) list.splice(i, 1); else list.push(v); }
  function M() { return S.ui.main; }

  var A = {
    // login / register
    authTab: function (d) { S.ui.login.isSignIn = d.i === '0'; render(); },
    toggleRemember: function () { S.ui.login.remember = !S.ui.login.remember; render(); },
    pickRole: function (d) { S.ui.login.role = d.v; render(); },
    demoEnter: function (d) { enterDemo(d.v === 'tutor' ? DEMO_TUTOR : DEMO_STUDENT); },
    switchDemo: function () {
      if (S.me === DEMO_STUDENT || S.me === DEMO_TUTOR) enterDemo(S.me === DEMO_STUDENT ? DEMO_TUTOR : DEMO_STUDENT);
    },
    confirmReset: function () { S.dialog = { type: 'reset' }; renderDialog(); },
    resetDemo: function () {
      storageRemove(STORE_KEY); storageRemove(SESSION_KEY);
      db = seed(); persist();
      S.me = null; S.typing = {};
      navigate('login');
      showSnack('Demo data has been reset');
    },
    doLogin: function () {
      var L = S.ui.login;
      if (L.loading) return;
      var email = L.email.trim().toLowerCase();
      if (!email) return showSnack('Email is required');
      if (!L.pw) return showSnack('Password is required');
      L.loading = true; render();
      setTimeout(function () {
        if (S.route !== 'login' || S.ui.login !== L) return;
        L.loading = false;
        var r = Auth.login(email, L.pw);
        if (r.error) { render(); showSnack(r.error); return; }
        setSession(r.user.email, L.remember);
        navigate('main');
        flushNotifications();
      }, 650);
    },
    doRegister: function () {
      var L = S.ui.login;
      if (L.loading) return;
      var email = L.regEmail.trim().toLowerCase();
      if (!L.regEmail.trim()) return showSnack('Email is required');
      if (L.regPw !== L.regConfirm) return showSnack('Passwords do not match');
      if (!L.role) return showSnack('Please select a role');
      L.loading = true; render();
      setTimeout(function () {
        if (S.route !== 'login' || S.ui.login !== L) return;
        L.loading = false;
        var r = Auth.register(email, L.regPw, L.role);
        if (r.error) { render(); showSnack(r.error); return; }
        setSession(email, true);
        navigate(r.user.role === 'Teach' ? 'registration_page' : 'student_registration_page');
      }, 650);
    },
    regBack: function () { logout(); },
    srToggle: function (d) { toggleIn(S.ui.student_registration_page.subjects, d.v); render(); },
    srLevel: function (d) { toggleIn(S.ui.student_registration_page.levels, d.v); render(); },
    srSave: function () {
      var R = S.ui.student_registration_page, u = me(); if (!u) return;
      if (!R.name.trim() || !R.subjects.length || !R.levels.length) return showSnack('Add your name, subjects and at least one school level.');
      u.name = R.name.trim(); u.subjects = R.subjects.slice(); u.schoolLevel = R.levels.slice();
      Auth.saveUserProfile(u);
      navigate('main');
    },
    trToggle: function (d) { toggleIn(S.ui.registration_page[d.f], d.v); render(); },
    trSave: function () {
      var R = S.ui.registration_page, u = me(); if (!u) return;
      if (!R.name.trim() || !R.subjects.length || !R.levels.length) return showSnack('Add your name, subjects and teaching levels.');
      u.name = R.name.trim(); u.bio = R.bio; u.price = R.price; u.subjects = R.subjects.slice();
      u.schoolLevel = R.levels.slice(); u.preferences = R.prefs.join(', ');
      Auth.saveUserProfile(u);
      navigate('calendar', 'push');
    },

    // calendar
    calPrev: function () {
      var C = S.ui.calendar, target = new Date(C.year, C.month - 1, 1), now = new Date();
      if (target < new Date(now.getFullYear(), now.getMonth(), 1)) return;
      C.year = target.getFullYear(); C.month = target.getMonth(); C.dayKey = null; render();
    },
    calNext: function () {
      var C = S.ui.calendar, target = new Date(C.year, C.month + 1, 1);
      C.year = target.getFullYear(); C.month = target.getMonth(); C.dayKey = null; render();
    },
    calDay: function (d) {
      var C = S.ui.calendar;
      C.dayKey = dateKey(C.year, C.month, +d.day);
      render();
    },
    calSlot: function (d) {
      var C = S.ui.calendar, key = C.dayKey;
      if (!key || isSessionPast(key, d.s)) return;
      var map = C.availability[key] || (C.availability[key] = {});
      map[d.s] = !map[d.s];
      var index = C.selectedDates.indexOf(key);
      if (Object.values(map).some(Boolean)) {
        if (index < 0) C.selectedDates.push(key);
      } else if (index >= 0) {
        C.selectedDates.splice(index, 1);
        delete C.availability[key];
      }
      render();
    },
    calClear: function () {
      var C = S.ui.calendar, index = C.selectedDates.indexOf(C.dayKey);
      if (index >= 0) C.selectedDates.splice(index, 1);
      delete C.availability[C.dayKey];
      render();
    },
    calSave: function () {
      var C = S.ui.calendar, u = me();
      if (u) {
        if (!sameAvailability(u.availability, C.availability)) u.customAvailability = true;
        u.selectedDates = C.selectedDates.slice();
        u.availability = clone(C.availability);
        Auth.saveUserProfile(u);
      }
      if (S.stack.indexOf('main') >= 0) {
        while (S.stack.length && S.stack[S.stack.length - 1] !== 'main') S.stack.pop();
        navigateUp();
        showSnack('Availability saved');
      } else navigate('main');
    },
    calCancel: function () { if (S.stack.includes('main')) navigateUp(); else navigate('main'); },

    // dashboards
    tab: function (d) { var m = M(); m.tab = +d.i; m.chat = null; m.scheduling = null; m.draft = ''; render(); },
    subTab: function (d) { M().upcoming = d.v === '1'; render(); },
    openProfile: function () { M().showProfile = true; M().sp = null; render(); },
    closeProfile: function () { M().showProfile = false; render(); },
    logout: function () { logout(); },
    changePw: function () { showSnack('Change Password is not available in this demo'); },
    deleteAcc: function () { showSnack('Delete Account is disabled in this demo'); },
    rate: function (d) {
      var s = Repo.session(d.id); if (!s) return;
      S.dialog = { type: 'feedback', id: d.id, rating: s.studentRating ? Math.floor(s.studentRating) : 0 };
      renderDialog();
    },
    dlgStar: function (d) { S.dialog.rating = +d.v; renderDialog(); },
    dlgClose: function () { S.dialog = null; renderDialog(); },
    dlgSubmitRating: function () {
      if (!S.dialog || S.dialog.rating < 1) return;
      Repo.updateSessionRating(S.dialog.id, S.dialog.rating);
      S.dialog = null; render();
    },
    askDelete: function (d) {
      var s = Repo.session(d.id); if (!s) return;
      var isTutor = me().role === 'Teach';
      S.dialog = { type: 'delete', id: d.id, name: isTutor ? (s.studentName || s.studentEmail) : (s.tutorName || s.tutorEmail) };
      renderDialog();
    },
    dlgDelete: function () {
      Repo.deleteConversation(S.dialog.id, S.me);
      S.dialog = null; render();
    },
    openChat: function (d) { M().chat = d.id; M().draft = ''; render(); },
    closeChat: function () { M().chat = null; render(); },
    sendMsg: function () {
      var m = M(), text = (m.draft || '').trim();
      if (!text || !m.chat) return;
      Repo.sendMessage(m.chat, S.me, text);
      m.draft = '';
      render();
      var inp = document.querySelector('[data-bind="ui.main.draft"]'); if (inp) inp.focus();
      simulatePartnerReply(m.chat, S.me);
    },
    accept: function (d) {
      if (Repo.updateSessionStatus(d.id, 'accepted')) { render(); showSnack('Lesson accepted'); }
      else showSnack('This time is no longer available. You can decline the request.');
    },
    decline: function (d) { Repo.updateSessionStatus(d.id, 'declined'); render(); },

    // tutors tab
    filterMode: function (d) { var m = M(); m.filter = m.filter === d.v ? 'NONE' : d.v; render(); },
    refreshTutors: function () { render(); },
    subjectFilter: function (d) { var m = M(); m.subjectFilter = m.subjectFilter === d.v ? null : d.v; render(); },
    dateFilter: function (d) {
      var m = M(), base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + m.monthOffset);
      m.dateFilter = dateKey(base.getFullYear(), base.getMonth(), +d.day); render();
    },
    filterPrev: function () { if (M().monthOffset > 0) M().monthOffset--; render(); },
    filterNext: function () { M().monthOffset++; render(); },
    clearFilters: function () { M().dateFilter = null; M().subjectFilter = null; render(); },
    viewSchedule: function (d) {
      var now = new Date();
      M().scheduling = d.email;
      M().booking = { year: now.getFullYear(), month0: now.getMonth(), day: null, slot: null, message: '' };
      if (M().dateFilter && db.users[d.email] && Repo.freeSlots(me(), db.users[d.email], M().dateFilter).length) {
        var selected = decodeDate(M().dateFilter);
        Object.assign(M().booking, { year: selected.getFullYear(), month0: selected.getMonth(), day: selected.getDate() });
      }
      render();
    },
    bookDay: function (d) { var B = M().booking; B.day = +d.day; B.slot = null; render(); },
    bookSlot: function (d) { M().booking.slot = d.s; render(); },
    bookPrev: function () {
      var B = M().booking, now = new Date();
      if (B.year > now.getFullYear() || (B.year === now.getFullYear() && B.month0 > now.getMonth())) {
        if (B.month0 === 0) { B.month0 = 11; B.year--; } else B.month0--;
        B.day = null; B.slot = null; render();
      }
    },
    bookNext: function () {
      var B = M().booking;
      if (B.month0 === 11) { B.month0 = 0; B.year++; } else B.month0++;
      B.day = null; B.slot = null; render();
    },
    bookSubmit: function () {
      var m = M(), B = m.booking, t = db.users[m.scheduling], u = me();
      if (!B.day || !B.slot || !t || !u) return;
      var s = Repo.sendSessionRequest(u, t, dateKey(B.year, B.month0, B.day), B.slot, B.message.trim());
      if (!s) { B.slot = null; render(); return showSnack('Choose a different time. That slot is no longer available.'); }
      m.scheduling = null; m.booking = null; m.tab = 0;
      render();
      showSnack('Session request sent to ' + (t.name || t.email));
      simulateTutorDecision(s.id);
    },
    bookCancel: function () { M().scheduling = null; M().booking = null; render(); },

    // student profile
    spSubject: function (d) { toggleIn(M().sp.subjects, d.v); render(); },
    spLevel: function (d) { toggleIn(M().sp.levels, d.v); render(); },
    spSave: function () {
      var u = me(), P = M().sp; if (!u || !P) return;
      u.subjects = P.subjects.slice(); u.schoolLevel = P.levels.slice(); u.photoUri = P.photo;
      Auth.saveUserProfile(u); render(); showSnack('Settings saved');
    },

    // tutor profile
    openCalendar: function () { navigate('calendar', 'push'); },
    tpToggle: function (d) { toggleIn(M().tp[d.f], d.v); render(); },
    tpEdit: function (d) { if (d.v === 'bio') M().tp.editingBio = true; else M().tp.editingPrice = true; render(); },
    tpDone: function (d) { if (d.v === 'bio') M().tp.editingBio = false; else M().tp.editingPrice = false; render(); },
    tpCheck: function () {
      var b = document.getElementById('tpSave'), u = me();
      if (b && u && M().tp) b.disabled = !tpHasChanges(u, M().tp);
    },
    tpSave: function () {
      var u = me(), P = M().tp; if (!u || !P) return;
      u.subjects = P.subjects.slice(); u.schoolLevel = P.levels.slice(); u.bio = P.bio; u.price = P.price; u.photoUri = P.photo;
      Auth.saveUserProfile(u); render(); showSnack('Profile saved');
    },

    // overlays
    dismissSnack: function () { clearTimeout(snackTimer); $('#snackbar').innerHTML = ''; },
    dismissHeads: function () { hideHeads(); }
  };

  // ── Event wiring ─────────────────────────────────────────────────────────
  function setPath(path, value) {
    var parts = path.split('.'), o = S;
    for (var i = 0; i < parts.length - 1; i++) { if (o[parts[i]] == null) return; o = o[parts[i]]; }
    o[parts[parts.length - 1]] = value;
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el || el.disabled) return;
    var fn = A[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el.dataset, el); }
  });
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el.dataset || !el.dataset.bind) return;
    setPath(el.dataset.bind, el.value);
    if (el.dataset.after && A[el.dataset.after]) A[el.dataset.after](el.dataset, el);
  });
  document.addEventListener('keydown', function (e) {
    var el = e.target;
    if (e.key === 'Enter' && el.tagName === 'INPUT' && el.dataset && el.dataset.enter && A[el.dataset.enter]) {
      e.preventDefault(); A[el.dataset.enter](el.dataset, el);
    }
  });
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el.dataset || !el.dataset.file || !el.files || !el.files[0]) return;
    var target = el.dataset.file, file = el.files[0];
    readAsSmallDataUrl(file, function (url) {
      var m = S.ui.main;
      if (m && m[target]) { m[target].photo = url; render(); if (target === 'tp') A.tpCheck(); }
    });
  });
  $('#screen').addEventListener('toggle', function (e) {
    if (e.target.matches('.auth-options') && S.route === 'login') S.ui.login.showAuth = e.target.open;
  }, true);
  $('#dialog').addEventListener('cancel', function (e) {
    e.preventDefault();
    A.dlgClose();
  });

  // Downscale a picked image so it fits comfortably into localStorage.
  function readAsSmallDataUrl(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var size = 160, c = document.createElement('canvas');
          c.width = size; c.height = size;
          var ctx = c.getContext('2d'), s = Math.min(img.width, img.height);
          ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
          cb(c.toDataURL('image/jpeg', 0.82));
        } catch (err) { showSnack('Could not load this image'); }
      };
      img.onerror = function () { showSnack('Could not load this image'); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // ── Phone scaling + clock ────────────────────────────────────────────────

  loadDb();
  db.sessions.forEach(function (s) { if (s.autoAccept && s.status === 'pending') simulateTutorDecision(s.id); });
  var saved = storageGet(SESSION_KEY);
  if (saved && db.users[saved]) {
    S.me = saved;
    navigate('main');
    flushNotifications();
  } else {
    navigate('login');
  }
})();
