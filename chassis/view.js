/* M14 public page (since 1.5.0): view.html#<token>, one share of the public view (modules/public-view.js). Plain shell code: it
 * holds no hub data and needs no sign-in. It reads the copy the module made, the manifest <token>.json and the parts
 * <token>.<n>.json as they are needed, from config public.base (an address ending in a slash) or from Storage
 * (<public.files>/<token>.json in the web config's storageBucket; its `emulator` reads the local emulator). It draws a menu of
 * the set's pages when there are several, main with its views (data-pv) and the drawers (data-pd), Print and Copy link.
 * Every screen has its own address, view.html#<token>/<page>?<view>&d=<drawer>&dt=<tab>, so Back and Forward work and a screen
 * with a drawer open can be sent as it is. Each part carries the manifest's gen: a part of another gen, or one that is gone,
 * means the share was refreshed while the page was open, so the manifest is read again and the screen drawn again.
 * Nothing here leads to a hub page outside the copy. Words: the pub* labels in hub.config.js. Look: the hub's tokens, fonts and
 * skin, set as the chassis sets them. */
(function () {
  var cfg = window.HUB_CONFIG || {}, P = cfg.public || {}, fb = window[(cfg.gate || {}).firebase || 'FIREBASE_CONFIG'] || {};
  var DEF = { pubMenu: 'Pages in this link', pubClose: 'Close the details', pubLoading: 'Loading…', pubNotShared: 'This link does not show anything',
    pubNotSharedBody: 'It may have been turned off, or the address is incomplete.', pubFailed: 'This page could not be loaded. Try again in a moment.',
    pubNote: 'A copy of the hub as of {date}.', pubPrint: 'Print', pubCopyLink: 'Copy link to this screen', pubCopied: 'Copied', skip: 'Skip to the content' };
  var L = Object.assign({}, DEF, cfg.labels || {});
  var $ = function (id) { return document.getElementById(id); };
  var all = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var t = function (k, v) { var s = L[k] != null ? L[k] : k; Object.keys(v || {}).forEach(function (x) { s = s.split('{' + x + '}').join(v[x]); }); return s; };
  var base = (document.currentScript && document.currentScript.src || '').replace(/[^\/]*$/, '');
  var TOKEN = '', MAN = null, PARTS = {}, CUR = { view: '', ref: '', tab: '' }, DRAWER = null, lastFocus = null, SEQ = 0;

  /* ─── the hub's look: the chassis's token names (hub-core.js), light and dark, fonts, skin and module styles ─── */
  (function () {
    var BRAND = { accent: 'primary-deep', bg: 'surface-base', soft: 'surface-tint', line: 'rule', ink: 'text-default', mute: 'text-soft', head: 'neutral-deep' }, KEY = {};
    Object.keys(BRAND).forEach(function (k) { KEY[BRAND[k]] = k; });
    var name = function (k) { return BRAND[k] ? '--' + BRAND[k] : KEY[k] ? '--' + k : '--hub-' + k.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); }); };
    var body = function (tk) { return Object.keys(tk || {}).filter(function (k) { return /^[a-z0-9][a-zA-Z0-9-]*$/.test(k); }).map(function (k) { return name(k) + ':' + String(tk[k]).replace(/[;{}]/g, ''); }).join(';'); };
    var css = ':root{' + body(cfg.tokens) + '}', dark = body(cfg.tokensDark), root = document.documentElement, f = cfg.fonts || {}, b = cfg.brand || {};
    if (dark) css += '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){' + dark + '}}:root[data-theme="dark"]{' + dark + '}';
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    if (!cfg.tokensDark && cfg.theme !== 'auto' && cfg.theme !== 'dark') root.setAttribute('data-theme', 'light');
    if (cfg.theme === 'dark') root.setAttribute('data-theme', 'dark');
    if (cfg.lang) root.setAttribute('lang', cfg.lang);
    if (f.body) root.style.setProperty('--hub-font', f.body);
    if (f.display) root.style.setProperty('--hub-font-head', f.display);
    var link = function (href) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); };
    if (f.import) link(f.import);
    (cfg.modules || []).forEach(function (m) { if (m === 'previews' || m === 'proposal') link(base + 'modules/' + m + '.css'); });
    [].concat(cfg.skin || []).forEach(link);
    if (b.favicon) { var ic = document.createElement('link'); ic.rel = 'icon'; ic.href = b.favicon; document.head.appendChild(ic); }
    $('app-brand').innerHTML = '<span>' + esc(b.name || '') + '</span>' + (b.sub ? '<small>' + esc(b.sub) + '</small>' : '');
    $('app-skip').textContent = t('skip');
    $('drawer-close').setAttribute('aria-label', t('pubClose'));
    $('pv-menu').setAttribute('aria-label', t('pubMenu'));
    root.style.setProperty('--htop', $('app-bar').offsetHeight + 'px');
  })();

  function message(title, body) {
    $('app-main').innerHTML = '<div class="notfound"><h1>' + esc(title) + '</h1>' + (body ? '<p class="lead">' + esc(body) + '</p>' : '') + '</div>';
    document.title = title;
  }
  /* where a file of the copy is: public.base, or Storage (the emulator when the web config says so) */
  function source(n) {
    var file = TOKEN + (n ? '.' + n : '') + '.json';
    if (P.base) return P.base + file;
    var emu = fb.emulator, port = emu === true ? 9199 : emu && emu.storage;
    var host = emu ? 'http://127.0.0.1:' + port : 'https://firebasestorage.googleapis.com';
    return host + '/v0/b/' + encodeURIComponent(fb.storageBucket || '') + '/o/' + encodeURIComponent(String(P.files || '').replace(/\/+$/, '') + '/' + file) + '?alt=media';
  }
  function fetchJson(n) {
    return fetch(source(n), { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function (r) {
      if (r.status === 404 || r.status === 403) return null;
      if (!r.ok) throw new Error('status ' + r.status);
      return r.json();
    });
  }
  function stale(why) { var e = new Error(why); e.stale = true; return e; }
  function part(n) {
    if (!PARTS[n]) {
      var man = MAN;
      PARTS[n] = fetchJson(n).then(function (p) {
        if (!p) throw stale('part ' + n + ' missing');
        if ((man.gen || p.gen) && p.gen !== man.gen) throw stale('part ' + n + ' of another copy');
        return p;
      });
      PARTS[n].catch(function () { delete PARTS[n]; });
    }
    return PARTS[n];
  }
  function manifest(d) { return d && d.v === 2 && d.menu && d.menu.length && d.views && d.views[d.first] != null ? d : null; }
  /* the manifest read again (a stale part). A refresh uploads its parts before its manifest, so a manifest still of the gen held
   * means the new one is on its way: read again a few times, 1.5 s apart */
  function renew(tries) {
    var was = MAN && MAN.gen; tries = tries == null ? 4 : tries;
    return fetchJson(0).then(function (data) {
      if (was && data && data.gen === was && tries > 0) return new Promise(function (ok) { setTimeout(ok, 1500); }).then(function () { return renew(tries - 1); });
      PARTS = {};
      var m = manifest(data); if (!m) throw new Error('gone');
      MAN = m; closeDrawer(false); CUR.view = ''; drawMenu();
    });
  }

  /* ─── addresses: #<token>/<page>?<view query>&d=<drawer>&dt=<tab> ─── */
  function resolveView(id) {
    if (!id) return MAN.first;
    if (MAN.views[id] != null) return id;
    if (MAN.alias && MAN.alias[id] != null && MAN.views[MAN.alias[id]] != null) return MAN.alias[id];
    var page = MAN.menu.filter(function (p) { return p.route === id.split('?')[0]; })[0];
    return page ? page.first : MAN.first;
  }
  function parse(h) {
    h = String(h || '').replace(/^#/, '');
    var out = { tok: h.slice(0, 22), view: '', ref: '', tab: '' }, rest = h.slice(22);
    if (rest.charAt(0) !== '/') return out;
    var i = rest.indexOf('?'), path = i < 0 ? rest : rest.slice(0, i), keep = [];
    (i < 0 ? [] : rest.slice(i + 1).split('&')).forEach(function (kv) {
      if (/^d=/.test(kv)) out.ref = decodeURIComponent(kv.slice(2)); else if (/^dt=/.test(kv)) out.tab = decodeURIComponent(kv.slice(3)); else if (kv) keep.push(kv);
    });
    try { out.view = decodeURI(path) + (keep.length ? '?' + decodeURI(keep.join('&')) : ''); } catch (e) { out.view = ''; }
    return out;
  }
  function hashOf(s) {
    var q = [];
    if (s.ref) q.push('d=' + encodeURIComponent(s.ref).replace(/%3A/gi, ':'));
    if (s.ref && s.tab) q.push('dt=' + encodeURIComponent(s.tab));
    return '#' + TOKEN + encodeURI(s.view) + (q.length ? (s.view.indexOf('?') < 0 ? '?' : '&') + q.join('&') : '');
  }
  function write(push) { var h = hashOf(CUR); if (location.hash === h) return; try { history[push ? 'pushState' : 'replaceState'](null, '', location.pathname + location.search + h); } catch (e) {} }

  /* ─── the menu of the set (several pages only) ─── */
  function drawMenu() {
    var m = MAN.menu, nav = $('pv-menu');
    if (m.length < 2) { nav.hidden = true; document.body.classList.remove('pv-has-menu'); return; }
    nav.innerHTML = '<p class="pv-menu-head">' + esc(MAN.title) + '</p><ul>' + m.map(function (p) {
      return '<li style="--d:' + (+p.depth || 0) + '"><a href="' + esc(hashOf({ view: p.first })) + '" data-pv="' + esc(p.first) + '" data-page="' + esc(p.route) + '">' + esc(p.title) + '</a></li>';
    }).join('') + '</ul>';
    nav.hidden = false; document.body.classList.add('pv-has-menu');
  }
  function markMenu() {
    var path = CUR.view.split('?')[0];
    all('#pv-menu [data-page]').forEach(function (a) { if (a.getAttribute('data-page') === path) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  function day(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(cfg.locale || 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + d.toTimeString().slice(0, 5); }

  /* ─── main: one view at a time ─── */
  function showView(id, focus) {
    id = resolveView(id);
    if (id === CUR.view && $('app-main').querySelector('.pv-note')) return Promise.resolve();
    var seq = ++SEQ;
    return part(MAN.views[id]).then(function (p) {
      if (seq !== SEQ) return;
      var m = $('app-main');
      CUR.view = id;
      m.innerHTML = p.views[id] + '<p class="pv-note">' + esc(t('pubNote', { date: day(MAN.takenAt) })) + '</p>';
      var page = MAN.menu.filter(function (x) { return x.route === id.split('?')[0]; })[0];
      document.title = (page && MAN.menu.length > 1 ? page.title + ' · ' : '') + MAN.title + ((cfg.brand || {}).name ? ' · ' + cfg.brand.name : '');
      markMenu(); markSelected();
      m.scrollTop = 0;
      if (focus) m.focus({ preventScroll: true });
      prefetch();
    });
  }
  function prefetch() {
    var want = {};
    all('#app-main [data-pd]').forEach(function (e) { var n = MAN.drawers[e.getAttribute('data-pd')]; if (n != null) want[n] = true; });
    Object.keys(want).slice(0, 4).forEach(function (n) { part(+n).catch(function () {}); });
  }
  function markSelected() {
    all('#app-main .sel').forEach(function (e) { e.classList.remove('sel'); });
    if (DRAWER) all('#app-main [data-pd]').forEach(function (e) { if (e.getAttribute('data-pd') === DRAWER.ref) e.classList.add('sel'); });
  }

  /* ─── drawers, as the chassis draws them ─── */
  function openDrawer(ref, tab) {
    if (MAN.drawers[ref] == null) return Promise.resolve(false);
    return part(MAN.drawers[ref]).then(function (p) {
      var it = p.drawers[ref]; if (!it) return false;
      var d = $('app-drawer');
      if (!d.classList.contains('open')) lastFocus = document.activeElement;
      DRAWER = { ref: ref, it: it }; CUR.ref = ref;
      $('drawer-title').textContent = it.title; $('drawer-sub').innerHTML = it.sub || '';
      paint(tab || it.tabs[0][0]);
      d.classList.add('open'); d.classList.toggle('wide', !!it.wide); d.classList.toggle('xwide', it.wide === 'x');
      d.setAttribute('aria-hidden', 'false'); d.removeAttribute('inert');
      document.body.classList.add('has-drawer'); document.body.classList.toggle('drawer-wide', !!it.wide && it.wide !== 'x'); document.body.classList.toggle('drawer-xwide', it.wide === 'x');
      $('app-scrim').hidden = false;
      markSelected();
      $('drawer-close').focus({ preventScroll: true });
      return true;
    });
  }
  function paint(key) {
    var it = DRAWER.it, cur = it.tabs.filter(function (x) { return x[0] === key; })[0] || it.tabs[0], bar = '';
    CUR.tab = cur[0] === it.tabs[0][0] ? '' : cur[0];
    if (it.tabs.length > 1) bar = '<div class="dtabs" role="tablist">' + it.tabs.map(function (x) {
      var on = x[0] === cur[0];
      return '<button type="button" role="tab" id="dtab-' + esc(x[0]) + '" aria-controls="dpanel" data-dt="' + esc(x[0]) + '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '">' + esc(x[1]) + '</button>';
    }).join('') + '</div>';
    $('drawer-body').innerHTML = bar + '<div class="dpanel" id="dpanel" role="tabpanel" tabindex="-1">' + cur[2] + '</div>';
    $('drawer-body').scrollTop = 0;
  }
  function closeDrawer(refocus) {
    var d = $('app-drawer'); CUR.ref = ''; CUR.tab = '';
    if (!d.classList.contains('open')) return;
    d.classList.remove('open', 'wide', 'xwide'); d.setAttribute('aria-hidden', 'true'); d.setAttribute('inert', '');
    document.body.classList.remove('has-drawer', 'drawer-wide', 'drawer-xwide'); $('app-scrim').hidden = true;
    var ref = DRAWER && DRAWER.ref; DRAWER = null; markSelected();
    if (refocus !== false) {
      var back = lastFocus && document.contains(lastFocus) && lastFocus !== document.body ? lastFocus : (ref && document.querySelector('#app-main [data-pd="' + CSS.escape(ref) + '"]')) || $('app-main');
      back.focus({ preventScroll: true });
    }
    lastFocus = null;
  }

  /* ─── one screen: a view, and a drawer on it or none ─── */
  function go(s, push, again) {
    var view = resolveView(s.view || CUR.view);
    return showView(view, push && view !== CUR.view).then(function () {
      if (s.ref && MAN.drawers[s.ref] != null) return (DRAWER && DRAWER.ref === s.ref ? Promise.resolve(paint(s.tab || DRAWER.it.tabs[0][0])) : openDrawer(s.ref, s.tab)).then(function () { write(push); });
      closeDrawer(push); write(push);
    }).catch(function (e) {
      if (e && e.stale && !again) { var at = { view: s.view || CUR.view, ref: s.ref, tab: s.tab }; return renew().then(function () { return go(at, push, true); }, function () { message(t('pubNotShared'), t('pubNotSharedBody')); }); }
      if (window.console) console.error('[view]', e); message(t('pubFailed'));
    });
  }

  /* ─── events ─── */
  document.addEventListener('click', function (e) {
    var c = e.target.closest && e.target.closest('[data-skip], [data-dt], [data-pd], [data-pv], #drawer-close, #app-scrim, #pv-print, #pv-copy');
    if (!c) return;
    if (c.hasAttribute('data-skip')) { e.preventDefault(); $('app-main').focus(); return; }
    if (!MAN) return;
    if (c.id === 'drawer-close' || c.id === 'app-scrim') { closeDrawer(); write(true); return; }
    if (c.id === 'pv-print') { window.print(); return; }
    if (c.id === 'pv-copy') { copyScreen(c); return; }
    if (c.hasAttribute('data-dt')) { paint(c.getAttribute('data-dt')); write(false); var b = $('drawer-body').querySelector('[data-dt="' + CSS.escape(c.getAttribute('data-dt')) + '"]'); if (b) b.focus({ preventScroll: true }); return; }
    if ((e.ctrlKey || e.metaKey || e.shiftKey) && c.getAttribute('href')) return;   /* a menu link opened in a new tab */
    e.preventDefault();
    go({ view: c.getAttribute('data-pv') || CUR.view, ref: c.getAttribute('data-pd') || '' }, true);
  });
  document.addEventListener('keydown', function (e) {
    var tg = e.target;
    if (e.key === 'Escape') { if (DRAWER) { closeDrawer(); write(true); } return; }
    if ((e.key === 'Enter' || e.key === ' ') && tg.matches && tg.matches('[data-pd], [data-pv]') && !tg.matches('button, a[href]')) { e.preventDefault(); tg.click(); return; }
    var bar = tg.closest && tg.closest('[role="tablist"]');
    if (bar && /^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) {
      var list = all('[role="tab"]', bar), at = list.indexOf(tg), to = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
      e.preventDefault(); list[to].focus(); list[to].click();
    }
  });
  /* Back, Forward and an address typed in: another token loads afresh, the same token moves to the screen */
  function onAddress() {
    var s = parse(location.hash);
    if (s.tok !== TOKEN) { location.reload(); return; }
    if (!MAN || (resolveView(s.view) === CUR.view && s.ref === CUR.ref && (s.tab || '') === CUR.tab)) return;
    go(s, false);
  }
  window.addEventListener('popstate', onAddress);
  window.addEventListener('hashchange', onAddress);
  function copyScreen(b) {
    var url = location.href, done = function () { b.textContent = t('pubCopied'); setTimeout(function () { b.textContent = t('pubCopyLink'); }, 1400); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { window.prompt(t('pubCopyLink'), url); }); else window.prompt(t('pubCopyLink'), url);
  }

  /* ─── load ─── */
  var first = parse(location.hash);
  TOKEN = first.tok;
  $('app-main').innerHTML = '<p class="hint">' + esc(t('pubLoading')) + '</p>';
  if (!/^[A-Za-z0-9_-]{22}$/.test(TOKEN) || (!P.base && !(fb.storageBucket && P.files))) { message(t('pubNotShared'), t('pubNotSharedBody')); return; }
  fetchJson(0).then(function (data) {
    MAN = manifest(data);
    if (!MAN) { message(t('pubNotShared'), t('pubNotSharedBody')); return; }
    var p = $('pv-print'); p.textContent = t('pubPrint'); p.hidden = false;
    var sh = $('pv-copy'); sh.textContent = t('pubCopyLink'); sh.hidden = false;
    drawMenu();
    return go({ view: first.view || MAN.first, ref: first.ref, tab: first.tab }, false);
  }).catch(function (e) { if (window.console) console.error('[view]', e); message(t('pubFailed')); });
})();
