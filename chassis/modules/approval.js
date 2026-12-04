/* M11 approval and write-back, neutral core only. An approval record plus a hook; publishing stays in the project's own scripts.
 *   Hub.approval.bar(ref) -> html          buttons for a record, put in a drawer
 *   Hub.approval.record(ref) -> record     the record as the store holds it, or null
 *   Hub.approval.store(adapter)            { get(ref) -> record, set(ref, record) -> Promise }; the default keeps records in this browser
 *   Hub.approval.onChange(fn(record))      the write-back hook a project connects to its publishing step; gets the record with rev
 * Since 1.6.0, an approval is bound to the content that was approved:
 *   Hub.approval.content([kind,] fn(ref, id) -> string | Promise<string> | null)
 *                                          the exact content of an item (its text, image URLs or hashes, as the project builds
 *                                          it). With a kind, for refs 'kind:id'; without, for any ref no kind function serves.
 *   Hub.approval.check(ref) -> Promise<{ state: 'none' | 'unversioned' | 'unchecked' | 'current' | 'changed', record }>
 *                                          unversioned: the record has no rev; unchecked: it has one, but no content function
 *                                          serves the ref here, so it cannot be checked (never publishable)
 *   Hub.approval.publishable(ref) -> Promise<boolean>
 *                                          true only for an approving state whose content is current (or unversioned, unless
 *                                          HUB_DATA.approval.requireRev); false on anything else, an error included
 *   Hub.approval.approving(stateId) -> boolean
 *   HubApproval.revOf(str) -> Promise<'sha256:…'>, HubApproval.revOfSync(str) -> 'sha256:…'   (also in Node: load this file and
 *                                          read globalThis.HubApproval, which works under either package type)
 * record: { ref, state, by, at, note, rev?, uid? }. rev is 'sha256:' + the lowercase hex SHA-256 of the content string's UTF-8
 * bytes (a lone surrogate as U+FFFD), the same as Node's 'sha256:' + createHash('sha256').update(str, 'utf8').digest('hex').
 * States and their words live in HUB_DATA.approval.states: [{ id, label, tone, action?, approves? }]. by is the typed name. With
 * HUB_DATA.approval.byAccount: true, a gate configured (HUB_CONFIG.gate) and its store signed in, by is the account's role
 * ('member' with none) and uid its uid; the email is shown to the person, never stored. FEATURE.md, "Approvals", has the contract. */
(function (root) {
  /* ─── HubApproval: the rev, with no DOM, so a publish script in Node computes the same value ─── */
  var K = [], H0 = [];
  (function () {
    var n = 2, found = 0;
    while (found < 64) {
      var prime = true; for (var d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
      if (prime) {
        if (found < 8) H0[found] = (Math.sqrt(n) % 1) * 4294967296 | 0;
        K[found] = (Math.cbrt(n) % 1) * 4294967296 | 0; found++;
      }
      n++;
    }
  })();
  /* UTF-8 bytes, a lone surrogate as U+FFFD (EF BF BD), as TextEncoder and Node's Buffer give; by hand where there is no TextEncoder */
  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    var out = [], i, c, d;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length && (d = str.charCodeAt(i + 1)) >= 0xDC00 && d <= 0xDFFF) { c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00); i++; }
      else if (c >= 0xD800 && c <= 0xDFFF) c = 0xFFFD;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xE0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
      else out.push(0xF0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return out;
  }
  function hex8(x) { return ('0000000' + (x >>> 0).toString(16)).slice(-8); }
  /* SHA-256 of a byte list, in plain JS: for a page without crypto.subtle (plain http off this machine) and for older Node */
  function sha256(bytes) {
    var l = bytes.length, nw = (((l + 8) >> 6) + 1) << 4, w = new Array(nw), i, j, t;
    for (i = 0; i < nw; i++) w[i] = 0;
    for (i = 0; i < l; i++) w[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
    w[l >> 2] |= 0x80 << (24 - (l % 4) * 8);
    w[nw - 2] = Math.floor(l / 0x20000000); w[nw - 1] = (l * 8) | 0;
    var h = H0.slice(), m = new Array(64), r = function (x, n) { return (x >>> n) | (x << (32 - n)); };
    for (j = 0; j < nw; j += 16) {
      for (t = 0; t < 64; t++) {
        if (t < 16) m[t] = w[j + t] | 0;
        else m[t] = (m[t - 16] + (r(m[t - 15], 7) ^ r(m[t - 15], 18) ^ (m[t - 15] >>> 3)) + m[t - 7] + (r(m[t - 2], 17) ^ r(m[t - 2], 19) ^ (m[t - 2] >>> 10))) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
      for (t = 0; t < 64; t++) {
        var t1 = (k + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + m[t]) | 0;
        var t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
    }
    return h.map(hex8).join('');
  }
  function need(str) { if (typeof str !== 'string') throw new TypeError('approval content must be a string, got ' + (str === null ? 'null' : typeof str)); return str; }
  var Appr = {
    revOfSync: function (str) { return 'sha256:' + sha256(utf8(need(str))); },
    /* never throws: anything that fails is a rejection */
    revOf: function (str) {
      return new Promise(function (ok) { need(str); ok(); }).then(function () {
        var c = root.crypto, sub = c && c.subtle;
        if (!sub || typeof TextEncoder === 'undefined') return Appr.revOfSync(str);
        return sub.digest('SHA-256', utf8(str)).then(function (buf) {
          return 'sha256:' + Array.prototype.map.call(new Uint8Array(buf), function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
        }, function () { return Appr.revOfSync(str); });
      });
    }
  };
  root.HubApproval = Appr;
  if (typeof module !== 'undefined' && module.exports) module.exports = Appr;
  if (typeof document === 'undefined' || !root.Hub || !root.Hub.route) return;

  /* ─── Hub.approval: the bar, the record and the hook ─── */
  var Hub = root.Hub, esc = Hub.esc, hooks = [], kinds = Object.create(null), anyKind = null;
  Hub.labelDefaults({ apprBy: 'Your name', apprByAccount: 'Signed in as', apprNote: 'Note', apprState: 'State: {state}', apprAt: '{by}, {at}', apprNeedName: 'Enter your name first.', apprNew: 'No decision yet',
    apprChanged: 'Changed since approval', apprChangedSince: 'Changed since this decision', apprContentFailed: 'The item could not be read, so nothing was recorded.',
    apprCheckFailed: 'Could not check against the content' });
  var local = {
    get: function (ref) { try { return JSON.parse(Hub.store.get('appr:' + ref) || 'null'); } catch (x) { return null; } },
    set: function (ref, rec) { Hub.store.set('appr:' + ref, JSON.stringify(rec)); return Promise.resolve(rec); }
  }, adapter = local;
  var conf = function () { return (root.HUB_DATA || {}).approval || {}; };
  var states = function () { return conf().states || []; };
  function approving(id) {
    var s = states(), marked = s.filter(function (x) { return x.approves; });
    return marked.length ? marked.some(function (x) { return x.id === id; }) : id === 'approved';
  }
  /* who decides, from the sign-in, only when the hub opts in (HUB_DATA.approval.byAccount: true) and a gate is configured
   * (HUB_CONFIG.gate) whose store (gate.store, default HubAuth) is signed in. The record gets the account's role ('member' with
   * none) and its uid; the email is only shown to the person, never kept. Otherwise null: the typed name, as before 1.6.0. */
  function account() {
    if (conf().byAccount !== true) return null;
    var G = (root.HUB_CONFIG || {}).gate; if (!G) return null;
    var A = root[G.store || 'HubAuth'], u = A && A.user; if (!u) return null;
    return { by: u.role ? String(u.role) : 'member', uid: u.uid ? String(u.uid) : '', show: String(u.email || u.role || 'member') };
  }
  function contentFn(ref) {
    var r = String(ref), k = r.split(':')[0], f = r.indexOf(':') > 0 && Object.prototype.hasOwnProperty.call(kinds, k) ? kinds[k] : null;
    return typeof f === 'function' ? f : anyKind;
  }
  /* the rev of a ref's content now: null with no function, or when it returns null (no content); rejects when the function
   * throws, rejects or returns anything but a string or null (undefined included) */
  function revNow(ref) {
    var fn = contentFn(ref); if (!fn) return Promise.resolve(null);
    var id = String(ref).slice(String(ref).indexOf(':') + 1);
    return Promise.resolve().then(function () { return fn(ref, id); }).then(function (c) { return c === null ? null : Appr.revOf(c); });
  }
  /* a store whose get throws is a rejection, never a throw */
  function read(ref) { return Promise.resolve().then(function () { return adapter.get(ref); }); }
  function check(ref) {
    return read(ref).then(function (rec) {
      if (!rec) return { state: 'none', record: null };
      if (!rec.rev) return { state: 'unversioned', record: rec };
      /* bound to content that nothing here can build: it cannot be checked, so it fails closed */
      if (!contentFn(ref)) return { state: 'unchecked', record: rec };
      /* content that is gone now no longer matches what was approved */
      return revNow(ref).then(function (rev) { return { state: rev && rev === rec.rev ? 'current' : 'changed', record: rec }; });
    });
  }
  function publishable(ref) {
    return read(ref).then(function (rec) {
      if (!rec || !approving(rec.state)) return false;
      return check(ref).then(function (c) { return c.state === 'current' || (c.state === 'unversioned' && conf().requireRev !== true); });
    }).then(null, function () { return false; });
  }
  function bar(ref) {
    var rec = adapter.get(ref), st = rec && states().filter(function (s) { return s.id === rec.state; })[0], who = account();
    if (rec && rec.rev) later();
    /* with the account's email in the field, a public copy (M14) leaves the whole box out */
    return '<div class="appr" data-appr="' + esc(ref) + '"' + (who ? ' data-pv-skip' : '') + '><p>' + (st ? '<span class="chip ' + esc(st.tone || '') + '">' + esc(st.label) + '</span>' + (rec.rev ? '<span data-appr-changed></span>' : '') + esc(Hub.t('apprAt', { by: rec.by, at: Hub.fmt.day(rec.at) })) : esc(Hub.t('apprNew'))) + (rec && rec.note ? '<br>' + esc(rec.note) : '') + '</p>' +
      (who ? '<label>' + esc(Hub.t('apprByAccount')) + ' <input type="text" data-appr-by data-appr-account value="' + esc(who.show) + '" readonly></label>'
        : '<label>' + esc(Hub.t('apprBy')) + ' <input type="text" data-appr-by value="' + esc(Hub.store.get('reviewer') || '') + '" autocomplete="name"></label>') +
      '<label>' + esc(Hub.t('apprNote')) + ' <input type="text" data-appr-note></label>' +
      '<div class="appr-do">' + states().map(function (s) { return '<button type="button" class="btn" data-appr-set="' + esc(s.id) + '">' + esc(s.action || s.label) + '</button>'; }).join('') + '</div></div>';
  }
  /* after a draw: each bar in the page whose record carries a rev is checked against the content now, and says so when it has
   * changed. Its box gets data-appr-check="current|changed|unchecked", or 'error' when the check failed (the content function
   * threw, rejected or returned neither a string nor null); unchecked and error show apprCheckFailed. The hash is
   * async, so this runs once the bar is in the page, and again on every render and drawer change, so a bar left open while
   * the data changes (Hub.render() keeps a drawer whose markup is the same) follows it. A bar for a record with no rev is drawn
   * as before 1.6.0 and never checked. */
  var pending = false, seq = 0, warn = function (k) { return '<span class="chip warn">' + esc(Hub.t(k)) + '</span>'; };
  function later() { if (pending || (Hub.search && Hub.search.drawing && Hub.search.drawing())) return; pending = true; setTimeout(sweep, 0); }
  function sweep() {
    pending = false;
    Array.prototype.forEach.call(document.querySelectorAll('.appr[data-appr] [data-appr-changed]'), function (slot) {
      var box = slot.closest('[data-appr]'), ref = box.getAttribute('data-appr'), mine = ++seq; box.__apprSeq = mine;
      check(ref).then(function (c) {
        if (box.__apprSeq !== mine) return;
        box.setAttribute('data-appr-check', c.state);
        slot.innerHTML = c.state === 'changed' ? warn(approving(c.record.state) ? 'apprChanged' : 'apprChangedSince') : c.state === 'unchecked' ? warn('apprCheckFailed') : '';
      }, function (e) { if (box.__apprSeq !== mine) return; box.setAttribute('data-appr-check', 'error'); slot.innerHTML = warn('apprCheckFailed'); console.error('[approval] check ' + ref, e); });
    });
  }
  Hub.onRender(later); Hub.onDrawer(later);
  /* decisions on one ref run one after another, and the last click wins: a click still waiting for its content when a newer
   * one on the same ref comes is dropped before it writes, so the store and the hook never end on an earlier intent */
  var latest = Object.create(null), queue = Object.create(null);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-appr-set]'); if (!b) return;
    var box = b.closest('[data-appr]'), ref = box.getAttribute('data-appr'), mine = account(), field = box.querySelector('[data-appr-by]'), who = mine ? mine.by : field.value.trim();
    /* an account field shows the email only to its owner: never take its value as a name if the account is gone by the click */
    if (!mine && field.hasAttribute('data-appr-account')) { Hub.say(Hub.t('apprNeedName')); box.outerHTML = bar(ref); return; }
    if (!who) { Hub.say(Hub.t('apprNeedName')); field.focus(); return; }
    if (!mine) Hub.store.set('reviewer', who);
    var rec = { ref: ref, state: b.getAttribute('data-appr-set'), by: who, at: new Date().toISOString(), note: box.querySelector('[data-appr-note]').value.trim() };
    if (mine && mine.uid) rec.uid = mine.uid;
    var tok = {}; latest[ref] = tok;
    var run = function () {
      if (latest[ref] !== tok) return;
      return revNow(ref).then(function (rev) {
        if (latest[ref] !== tok) return;
        if (rev) rec.rev = rev;
        return adapter.set(ref, rec).then(function () { var n = document.querySelector('[data-appr="' + CSS.escape(ref) + '"]'); if (n) n.outerHTML = bar(ref); hooks.forEach(function (fn) { fn(rec); }); });
      }, function (err) { if (latest[ref] !== tok) return; console.error('[approval] content ' + ref, err); Hub.say(Hub.t('apprContentFailed')); });
    };
    queue[ref] = (queue[ref] || Promise.resolve()).then(run, run);
  });
  Hub.approval = {
    bar: bar, record: function (ref) { return adapter.get(ref); }, store: function (a) { adapter = a; }, onChange: function (fn) { hooks.push(fn); },
    content: function (kind, fn) { if (typeof kind === 'function') anyKind = kind; else kinds[kind] = fn; },
    check: check, publishable: publishable, approving: approving, revOf: Appr.revOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
