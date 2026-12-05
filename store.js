/* Five Star hub: the shared answers and the assistant's notes (hub.config.js `after`, before assistant.js). Public page
 * code: it holds no data.
 *
 *   window.HubAnswers          answers to the interview questions, one per question, at hubs/fivestar/answers/q<n>
 *     has(n) get(n) text(n) save(n, text) -> Promise, onChange(fn)
 *   window.HubAssistantStore   the assistant's notes (in place of the old Feedback Drawer comments), hubs/fivestar/notes
 *     list() add(note) -> Promise
 *
 * Published hub: Firestore of the hub's project through the chassis sign-in store (HubAuth.firebase(), same app, same
 * account); firebase/firestore.rules let every account with a role (admin, team, client) read and write both. A local
 * preview (no sign-in) keeps both in this browser's localStorage. Records keep the shape the old Answer tab wrote
 * ({ values: { answer }, files, summary, author, uid, timestamp }), so answers given before 4 Dec 2026 still show. */
(function () {
  var H = window.Hub, A = window.HubAuth, PREFIX = ((H.config.storage || {}).prefix || 'hub') + ':';
  var ROOT = 'hubs/fivestar', answers = {}, notes = [], listeners = [], FS = null;
  var online = !!(window.HUB_GATED && A && A.user && A.canRead && A.canRead());
  var ls = { get: function (k, d) { try { return JSON.parse(localStorage.getItem(PREFIX + k) || 'null') || d; } catch (e) { return d; } },
             set: function (k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) {} } };
  var known = function () { return (window.HUB_QUESTIONS || []).map(function (q) { return q.id; }); };
  var changed = function () {
    listeners.forEach(function (f) { try { f(); } catch (e) { console.error('[store]', e); } });
    H.render();   /* 1.4.0+: stays put and repaints an open drawer, so a saved answer shows on its question at once */
  };
  var me = function () { return A && A.user ? { name: A.user.name || A.user.email, uid: A.user.uid } : { name: 'This browser', uid: null }; };

  window.HubAnswers = {
    has: function (n) { return known().indexOf('q' + n) >= 0; },
    get: function (n) { return answers['q' + n] || null; },
    text: function (n) { var r = answers['q' + n]; return r && r.values ? String(r.values.answer || '') : ''; },
    onChange: function (f) { listeners.push(f); },
    shared: function () { return !!FS; },   /* true once answers and notes go to the hub's Firestore, not this browser */
    save: function (n, text) {
      var who = me(), rec = { values: { answer: text }, files: (answers['q' + n] || {}).files || [], summary: text.slice(0, 20000), author: who.name, timestamp: Date.now() };
      if (who.uid) rec.uid = who.uid;
      if (!FS) { answers['q' + n] = rec; ls.set('answers', answers); changed(); return Promise.resolve(rec); }
      return FS.Fs.setDoc(FS.Fs.doc(FS.db, ROOT + '/answers', 'q' + n), rec).then(function () { return rec; });
    }
  };
  window.HubAssistantStore = {
    list: function () { return notes; },
    add: function (r) {
      var who = me(), rec = { kind: String(r.kind || 'note'), state: r.state || null, text: String(r.text || ''), target: r.target || {}, author: who.name, timestamp: Date.now() };
      if (who.uid) rec.uid = who.uid;
      if (!FS) { rec.id = 'n' + Date.now().toString(36); notes.push(rec); ls.set('notes', notes); return Promise.resolve(rec); }
      return FS.Fs.addDoc(FS.Fs.collection(FS.db, ROOT + '/notes'), rec).then(function (d) { rec.id = d.id; return rec; });
    }
  };

  if (!online) { answers = ls.get('answers', {}); notes = ls.get('notes', []); if (Object.keys(answers).length) changed(); return; }
  A.firebase().then(function (fb) { return fb.sdk('firestore').then(function (Fs) {
    var db = Fs.getFirestore(fb.app), cfg = window.FIREBASE_CONFIG || {}, emu = cfg.emulator === true ? {} : cfg.emulator;
    if (emu) Fs.connectFirestoreEmulator(db, '127.0.0.1', emu.firestore || 8080);   /* the emulator checks (check-gate.mjs); publish refuses such a config */
    FS = { Fs: Fs, db: db };
  }); }).then(function () {
    var Fs = FS.Fs;
    Fs.onSnapshot(Fs.collection(FS.db, ROOT + '/answers'), function (snap) {
      answers = {}; snap.forEach(function (d) { answers[d.id] = d.data(); }); changed();
    }, function (e) { console.error('[store] answers', e); });
    Fs.onSnapshot(Fs.query(Fs.collection(FS.db, ROOT + '/notes'), Fs.orderBy('timestamp')), function (snap) {
      notes = []; snap.forEach(function (d) { var x = d.data(); x.id = d.id; notes.push(x); });
      H.render();   /* the content review (Settings › Content review) shows decisions kept as notes */
    }, function (e) { console.error('[store] notes', e); });
  }, function (e) { console.error('[store]', e); });
})();
