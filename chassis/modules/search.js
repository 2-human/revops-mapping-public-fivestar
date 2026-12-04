/* M15 search: one search across the whole hub, built in this browser on the first search and never sent anywhere.
 * A page, HUB_DATA.search.route (default /search?q=<words>), a Search button in the top bar, and "/" anywhere outside a field:
 * it focuses the field on the search page, else opens the page. Results update as you type; a drawer result opens over the
 * results, on the tab that holds the words.
 * Two ways to build the index, and a hub may use both:
 *   draw (the default): every menu page, each main tab, the views of a page its own links lead to, and every drawer those open,
 *     with all their tabs, drawn offscreen through the hub's own route and drawer functions. No code per hub, and it finds what
 *     people see. It draws everything once, so a large hub waits on the first search, and it finds only what a page links.
 *   sources: Hub.search.source(fn(data) -> [{ title, text, ref? or route?, where? }]) reads the data directly. Fast, and it finds
 *     items no page lists; each source is code the hub keeps in step with its views. The page kinds (M16, M17) register theirs.
 *   HUB_DATA.search: { route?, draw?: false to use sources only, skip?: [routes], skipDrawers?: [types] }. An entry found both
 *   ways is listed once.
 * Drawing leaves the hub as it was: no address, tab memory or storage is written, the classes on main and body are put back,
 * and Hub.search.drawing() is true, so a view that does more than return markup can skip that part. The index is
 * built again when the data changes size, the menu changes, the group (M3) or period (M4) is switched, or after
 * Hub.search.reset(), which a live store calls when its records change in place (the tasks kind's status buttons do).
 *   Hub.search.find(words) -> [{ title, where, href, snippet, kind }] once Hub.search.index() has resolved.
 * List search early in modules: a drawer type registered before it loads is not drawn (the chassis keeps no list of them). */
(function () {
  var H = Hub, esc = H.esc, norm = H.norm, t = H.t;
  H.labelDefaults({ hsButton: 'Search', hsTitle: 'Search', hsLede: 'Every page and every item in this hub. The search runs in this browser.', hsField: 'Search the hub',
    hsBuilding: 'Reading the hub: {n} of {of}', hsNone: 'Nothing matches {q}.', hsCount: '{n} results', hsMore: 'The first {n} are shown. Add a word to narrow them.',
    hsPage: 'Page', hsItem: 'Item', hsHint: 'Type at least two letters.' });
  var MAX_PAGES = 400, MAX_DRAWERS = 3000, MAX_VIEWS = 40, SHOW = 60;
  var DR = {}, reg = H.drawer;
  H.drawer = function (type, fn) { DR[type] = fn; return reg.apply(H, arguments); };
  var sources = [], IDX = null, SIG = null, building = null, progress = { n: 0, of: 0 }, gen = 0;
  var opts = function () { return (window.HUB_DATA || {}).search || {}; };
  var route = function () { return opts().route || '/search'; };

  /* ─── what changes the index: the size of each data set, the menu, the routes and drawers, the group (M3) and period (M4)
   * the pages are drawn for, a reset ─── */
  function signature() {
    var D = window.HUB_DATA || {}, parts = [gen, H.routes().length, H.drawers().length, H.navItems().length,
      'g:' + (typeof H.group === 'function' ? H.group() : ''), 'p:' + (typeof H.periodKey === 'function' ? H.periodKey() : typeof H.periodLabel === 'function' ? H.periodLabel() : '')];
    Object.keys(D).forEach(function (k) { var v = D[k]; parts.push(k + ':' + (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0)); });
    return parts.join('|');
  }

  /* ─── drawing offscreen, with nothing written: the address, the tab memory and the hub's storage are set aside ─── */
  /* a view that does more than return markup (a class on main, a hook armed for the next draw) checks Hub.search.drawing() */
  var drawing = 0;
  function guarded(path, query, fn) {
    var st = H.state, keep = { path: st.path, query: st.query }, rs = history.replaceState, ps = history.pushState, set = H.store.set, del = H.store.del, tabbed = H.tabbed;
    var main = document.getElementById('app-main'), cls = [main && main.className, document.body.className];
    st.path = path; st.query = query || {}; drawing++;
    history.replaceState = history.pushState = function () {};
    H.store.set = H.store.del = function () {};
    /* every main tab drawn at once, each in its own part, so one draw indexes them all and a result names its tab */
    H.tabbed = function (base, tabs) {
      return tabs.map(function (x) { var h = ''; try { h = typeof x[2] === 'function' ? x[2]() : x[2]; } catch (e) {} return '<section data-hs-tab="' + esc(x[0]) + '" data-hs-label="' + esc(x[1]) + '">' + (h || '') + '</section>'; }).join('');
    };
    try { return fn() || ''; } catch (e) { return ''; } finally {
      history.replaceState = rs; history.pushState = ps; H.store.set = set; H.store.del = del; H.tabbed = tabbed;
      st.path = keep.path; st.query = keep.query; drawing--;
      if (main && main.className !== cls[0]) main.className = cls[0];
      if (document.body.className !== cls[1]) document.body.className = cls[1];
    }
  }
  function frag(html) { var tp = document.createElement('template'); tp.innerHTML = html || ''; return tp.content; }
  var BLOCKS = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,tr,td,th,figcaption,blockquote,pre,summary,caption,div,section,text,br';
  /* text in lines, so a result can show the line that matched */
  function lines(root) {
    root.querySelectorAll('script,style,noscript,template,.crumbs,.mtabs,.dtabs,.pg-arrows,input,select,textarea,button.bc-dd,[data-hs-skip]').forEach(function (e) { e.remove(); });
    root.querySelectorAll(BLOCKS).forEach(function (e) { e.after(document.createTextNode('\n')); });
    root.querySelectorAll('span,a,b,strong,em,code,small,label,button,time,mark,tspan').forEach(function (e) { e.after(document.createTextNode(' ')); });
    var out = [];
    String(root.textContent || '').split(/\n+/).forEach(function (x) { x = x.replace(/\s+/g, ' ').trim(); if (x.length > 1 && out[out.length - 1] !== x) out.push(x); });
    return out;
  }
  /* drawer references in a fragment: [data-d], and a link with ?d= */
  function refsIn(root) {
    var out = [];
    root.querySelectorAll('[data-d]').forEach(function (e) { out.push(e.getAttribute('data-d')); });
    root.querySelectorAll('a[href*="d="]').forEach(function (a) { var h = a.getAttribute('href') || '', i = h.indexOf('?'); if (i >= 0) { var d = new URLSearchParams(h.slice(i + 1)).get('d'); if (d) out.push(d); } });
    return out;
  }
  /* links to other screens of the hub: a page under this one, a filter, a view (never a drawer, which refsIn reads) */
  function linksIn(root) {
    var out = [];
    root.querySelectorAll('a[href^="#/"]').forEach(function (a) {
      var h = a.getAttribute('href').slice(1), i = h.indexOf('?'), path = i < 0 ? h : h.slice(0, i), q = {};
      if (i >= 0) new URLSearchParams(h.slice(i + 1)).forEach(function (v, k) { q[k] = v; });
      delete q.d; delete q.dt; out.push({ path: path, query: q });
    });
    return out;
  }
  var keyOf = function (path, q) { return H.hashFor(path, q).slice(1); };
  var titleOf = function (path) { return (H.titles || {})[path] || (H.navFind(path) || {}).label || ''; };
  var whereOf = function (path) { var s = H.sectionOf ? H.sectionOf(path) : null, ttl = titleOf(path); return [s && s.sec, ttl].filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(' › '); };
  function entry(o) {
    o.lines = (o.lines || []).filter(Boolean).map(String); o.parts = o.parts || null;
    o.nt = norm(o.title || ''); o.n = norm(o.lines.join('\n') + (o.parts ? '\n' + o.parts.map(function (p) { return p.lines.join('\n'); }).join('\n') : ''));
    return o;
  }

  /* ─── building, in slices so the page stays responsive ─── */
  function build(onStep) {
    var O = opts(), skip = [route()].concat(O.skip || []), skipD = O.skipDrawers || [], out = [], seenPage = {}, seenRef = {}, pages = [], refs = [];
    var skipped = function (path) { return skip.some(function (r) { return path === r || path.indexOf(r + '/') === 0; }); };
    function addPage(path, query, where) {
      var k = keyOf(path, query); if (seenPage[k] || pages.length >= MAX_PAGES || skipped(path) || !H.match(path)) return;
      seenPage[k] = 1; pages.push({ path: path, query: query, where: where });
    }
    function addRef(ref, path) { var ty = String(ref).split(':')[0]; if (seenRef[ref] || refs.length >= MAX_DRAWERS || skipD.indexOf(ty) >= 0 || !DR[ty]) return; seenRef[ref] = 1; refs.push({ ref: ref, path: path }); }
    (function walk(list) { list.forEach(function (n) { if (n.route) addPage(String(n.route).split('?')[0], {}, null); walk(n.children || []); }); })(O.draw === false ? [] : H.navItems());
    var views = {};
    function drawPage(p) {
      var r = H.match(p.path); if (!r) return;
      var rest = p.path === r.prefix ? '' : p.path.slice(r.prefix.length + 1), root = frag(guarded(p.path, p.query, function () { return r.fn(rest, p.query); }));
      refsIn(root).forEach(function (ref) { addRef(ref, p.path); });
      linksIn(root).forEach(function (l) { if (l.path !== p.path) addPage(l.path, l.query); else if ((views[p.path] = (views[p.path] || 0) + 1) <= MAX_VIEWS) addPage(l.path, l.query); });
      var h1 = root.querySelector('h1'), ttl = titleOf(p.path) || (h1 && h1.textContent.trim()) || p.path, tabs = root.querySelectorAll('section[data-hs-tab]');
      var parts = [].map.call(tabs, function (s) { var q = Object.assign({}, p.query, { tab: s.getAttribute('data-hs-tab') }); return { label: s.getAttribute('data-hs-label'), href: '#' + keyOf(p.path, q), lines: lines(s.cloneNode(true)) }; });
      tabs.forEach(function (s) { s.remove(); });
      var qs = Object.keys(p.query).length ? ' (' + Object.keys(p.query).map(function (k) { return p.query[k]; }).join(', ') + ')' : '';
      out.push(entry({ kind: 'page', key: '#' + keyOf(p.path, p.query), title: ttl + qs, where: whereOf(p.path), href: '#' + keyOf(p.path, p.query), lines: lines(root), parts: parts.length ? parts : null }));
    }
    function drawRef(x) {
      var i = x.ref.indexOf(':'), ty = x.ref.slice(0, i), id = x.ref.slice(i + 1), item = null;
      guarded(x.path, {}, function () { item = DR[ty](id); });
      if (!item) return;
      var parts = (item.tabs || [['info', '', '']]).map(function (tb) {
        var root = frag(guarded(x.path, {}, function () { return typeof tb[2] === 'function' ? tb[2]() : tb[2]; }));
        refsIn(root).forEach(function (r) { addRef(r, x.path); });
        return { key: tb[0], label: tb[1], first: false, lines: lines(root) };
      });
      if (parts[0]) parts[0].first = true;
      var sub = frag(item.sub || '').textContent;
      out.push(entry({ kind: 'drawer', key: x.ref, ref: x.ref, title: item.title || x.ref, where: [whereOf(x.path), sub].filter(Boolean).join(' · '), lines: [], parts: parts }));
    }
    var pi = 0, di = 0;
    return new Promise(function (done) {
      (function slice() {
        var t0 = Date.now();
        while (Date.now() - t0 < 30) {
          if (pi < pages.length) drawPage(pages[pi++]);
          else if (di < refs.length) drawRef(refs[di++]);
          else break;
        }
        progress = { n: pi + di, of: pages.length + refs.length }; if (onStep) onStep(progress);
        if (pi < pages.length || di < refs.length) return setTimeout(slice, 0);
        /* a view of a page that a filter link leads to, holding nothing the page itself doesn't, is left out */
        var base = {}; out.forEach(function (e) { if (e.kind === 'page' && e.href.indexOf('?') < 0) base[e.href] = e; });
        out = out.filter(function (e) {
          if (e.kind !== 'page' || e.href.indexOf('?') < 0 || e.parts) return true;
          var b = base[e.href.split('?')[0]]; if (!b) return true;
          var have = {}; b.lines.concat.apply(b.lines, (b.parts || []).map(function (p) { return p.lines; })).forEach(function (l) { have[l] = 1; });
          return e.lines.some(function (l) { return !have[l]; });
        });
        /* sources, after drawing: an entry already found by drawing is kept as drawn */
        var seen = {}; out.forEach(function (e) { seen[e.key] = 1; });
        sources.forEach(function (fn) {
          var list = []; try { list = fn(window.HUB_DATA || {}) || []; } catch (e) { if (window.console) console.warn('hub search: a source failed: ' + (e && e.message || e)); }
          list.forEach(function (x) {
            if (!x || !x.title) return;
            var path = String(x.route || '/').split('?')[0], key = x.ref || '#' + (x.route || '/') + '|' + x.title, text = [].concat(x.text || []).filter(Boolean).map(String);
            if (seen[key]) return; seen[key] = 1;
            out.push(entry(x.ref ? { kind: 'drawer', key: key, ref: x.ref, title: x.title, where: x.where || whereOf(path), lines: [], parts: [{ key: null, first: true, lines: text }] }
              : { kind: 'page', key: key, title: x.title, where: x.where || whereOf(path), href: '#' + (x.route || '/'), lines: text }));
          });
        });
        done(out);
      })();
    });
  }
  function index() {
    var sig = signature();
    if (IDX && SIG === sig) return Promise.resolve(IDX);
    if (building && building.sig === sig) return building.p;
    var p = build(function () { paintProgress(); }).then(function (list) { if (building && building.p === p) building = null; IDX = list; SIG = sig; return list; });
    building = { sig: sig, p: p };
    return p;
  }

  /* ─── finding: every word, accent-insensitive, title hits first ─── */
  /* a line's normalized text with each character's place in the original, so the words found can be marked in the original */
  function mapped(s) { var n = '', at = []; for (var i = 0; i < s.length; i++) { var c = norm(s.charAt(i)); for (var j = 0; j < c.length; j++) { n += c.charAt(j); at.push(i); } } return { n: n, at: at }; }
  function mark(s, words) {
    var m = mapped(s), hits = [];
    words.forEach(function (w) { var i = m.n.indexOf(w); while (i >= 0 && w) { hits.push([m.at[i], m.at[i + w.length - 1] + 1]); i = m.n.indexOf(w, i + w.length); } });
    hits.sort(function (a, b) { return a[0] - b[0]; });
    var out = '', at = 0; hits.forEach(function (h) { if (h[0] < at) return; out += esc(s.slice(at, h[0])) + '<mark>' + esc(s.slice(h[0], h[1])) + '</mark>'; at = h[1]; });
    return out + esc(s.slice(at));
  }
  function snippet(line, words) {
    var m = mapped(line), i = Math.max(0, m.n.indexOf(words[0])), start = m.at[i] || 0, s = line;
    if (line.length > 180) { var from = Math.max(0, start - 60); s = (from ? '…' : '') + line.slice(from, from + 180) + (from + 180 < line.length ? '…' : ''); }
    return mark(s, words);
  }
  function find(q) {
    var words = norm(q).split(/\s+/).filter(Boolean); if (!words.length || !IDX) return [];
    var out = [];
    IDX.forEach(function (e) {
      if (!words.every(function (w) { return e.nt.indexOf(w) >= 0 || e.n.indexOf(w) >= 0; })) return;
      var score = words.filter(function (w) { return e.nt.indexOf(w) >= 0; }).length * 10 + (e.nt.indexOf(words[0]) === 0 ? 5 : 0) + (e.kind === 'page' ? 1 : 0);
      /* the part that holds the most words: a main tab or a drawer tab */
      var best = null, bestN = -1, line = null;
      (e.parts || []).forEach(function (p) { var n = norm(p.lines.join('\n')), c = words.filter(function (w) { return n.indexOf(w) >= 0; }).length; if (c > bestN) { bestN = c; best = p; } });
      var own = words.filter(function (w) { return norm(e.lines.join('\n')).indexOf(w) >= 0; }).length;
      var pool = best && bestN > own ? best.lines : e.lines.length ? e.lines : best ? best.lines : [];
      pool.some(function (l) { if (words.some(function (w) { return norm(l).indexOf(w) >= 0; })) { line = l; return true; } return false; });
      var href = e.href;
      if (best && bestN > own && best.href) href = best.href;
      if (e.kind === 'drawer') { var q2 = Object.assign({}, H.state.query, { d: e.ref }); delete q2.dt; if (H.state.path === route()) { if (q.trim()) q2.q = q.trim(); else delete q2.q; } if (best && !best.first && best.key && bestN > 0) q2.dt = best.key; href = H.hashFor(H.state.path || route(), q2); }
      out.push({ kind: e.kind, title: e.title, where: e.where + (best && bestN > own && best.label && e.kind === 'page' ? ' › ' + best.label : ''), href: href, ref: e.ref || null, snippet: line ? snippet(line, words) : '', score: score });
    });
    return out.sort(function (a, b) { return b.score - a.score || a.title.localeCompare(b.title); });
  }

  /* ─── the page ─── */
  var FIELD = 'hs-field';
  function results(q) {
    var words = norm(q || '').split(/\s+/).filter(Boolean);
    if (!words.length || norm(q).replace(/\s/g, '').length < 2) return '<p class="empty">' + esc(t('hsHint')) + '</p>';
    if (!IDX || SIG !== signature()) return '<p class="hs-wait" role="status">' + esc(t('hsBuilding', { n: progress.n, of: progress.of || '…' })) + '</p>';
    var hits = find(q);
    if (!hits.length) return '<p class="empty">' + esc(t('hsNone', { q: q })) + '</p>';
    return '<p class="hs-count" role="status">' + esc(t('hsCount', { n: hits.length })) + (hits.length > SHOW ? ' ' + esc(t('hsMore', { n: SHOW })) : '') + '</p><ol class="hs-list">' + hits.slice(0, SHOW).map(function (h) {
      return '<li><a href="' + esc(h.href) + '"><b>' + esc(h.title) + '</b></a> <span class="chip">' + esc(t(h.kind === 'page' ? 'hsPage' : 'hsItem')) + '</span>' + (h.where ? '<span class="hs-where">' + esc(h.where) + '</span>' : '') + (h.snippet ? '<span class="hs-snip">' + h.snippet + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
  }
  function box() { return document.querySelector('#app-main [data-hs-results]'); }
  function paint() { var b = box(), f = document.getElementById(FIELD); if (b) b.innerHTML = results(f ? f.value : H.state.query.q || ''); }
  var paintProgress = function () { if (box()) paint(); };
  function view(rest, q) {
    var cur = q.q || '';
    setTimeout(function () { if (box()) index().then(paint); }, 0);
    return H.parts.head(t('hsTitle'), t('hsLede')) + '<form class="hs-form" role="search" data-hs-form><input id="' + FIELD + '" class="search hs-input" type="search" name="q" autocomplete="off" value="' + esc(cur) + '" aria-label="' + esc(t('hsField')) + '" placeholder="' + esc(t('hsField')) + '"></form><div data-hs-results aria-live="polite">' + results(cur) + '</div>';
  }
  /* the words go into the address as they are typed, with no redraw: the chassis reads its state from the address */
  var typing = null, wasFocused = false;
  function write(q) {
    var query = Object.assign({}, H.state.query); if (q) query.q = q; else delete query.q;
    H.state.query = query;
    try { history.replaceState(history.state, '', location.pathname + location.search + H.hashFor(H.state.path, query)); } catch (e) {}
    /* the page trail (M18) records on a draw; this changes the address with none, so its step for this page takes the words */
    if (H.pageTrail && H.pageTrail.amend) H.pageTrail.amend();
  }
  /* words typed just before a result or another link is clicked reach the address before the page changes */
  function flush() { if (typing == null) return; clearTimeout(typing); typing = null; var f = document.getElementById(FIELD); if (f && H.state.path === route()) write(f.value.trim()); }
  document.addEventListener('input', function (e) {
    if (e.target.id !== FIELD) return;
    var v = e.target.value; index().then(paint); paint();
    clearTimeout(typing); typing = setTimeout(function () { typing = null; write(v.trim()); }, 300);
  });
  document.addEventListener('click', function (e) { if (typing != null && e.target.closest && e.target.closest('a[href], [data-d], [data-pg-step]')) flush(); }, true);
  document.addEventListener('submit', function (e) { if (e.target.closest && e.target.closest('[data-hs-form]')) { e.preventDefault(); clearTimeout(typing); typing = null; write(document.getElementById(FIELD).value.trim()); paint(); } });
  document.addEventListener('focusin', function (e) { if (e.target.id === FIELD) { wasFocused = true; index().then(paint); } });
  document.addEventListener('focusout', function (e) { if (e.target.id === FIELD) wasFocused = false; });
  /* a redraw of the search page (a live store, a group switch) keeps the field's focus and caret */
  H.onRender(function () { var f = document.getElementById(FIELD); if (f && wasFocused && document.activeElement !== f) { var n = f.value.length; f.focus({ preventScroll: true }); try { f.setSelectionRange(n, n); } catch (x) {} } });
  /* "/" outside a field: the field, or the page */
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    var a = document.activeElement; if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    if (document.querySelector('[data-hub-esc]')) return;
    e.preventDefault();
    var f = document.getElementById(FIELD); if (f) { f.focus(); f.select(); return; }
    wasFocused = true; location.hash = '#' + route();
    setTimeout(function () { var g = document.getElementById(FIELD); if (g) g.focus(); }, 0);
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-hs-go]'); if (!b) return;
    var f = document.getElementById(FIELD); if (f) { f.focus(); return; }
    wasFocused = true; location.hash = '#' + route();
  });
  H.ready(function () {
    H.route(route(), view);
    if (!(H.titles || {})[route()]) H.titles[route()] = t('hsTitle');   /* the tab title, and the page trail's name for it */
    H.bar('<button type="button" class="topbtn" data-hs-go aria-keyshortcuts="/" title="' + esc(t('hsButton')) + ' (/)">' + esc(t('hsButton')) + '</button>');
  });

  H.search = {
    /* fn(data) -> [{ title, text: string or list, ref: 'type:id' (a drawer) or route: '/page' (a page), where? }] */
    source: function (fn) { if (typeof fn === 'function') { sources.push(fn); gen++; } },
    reset: function () { gen++; },
    index: index,
    find: find,
    route: route,
    drawing: function () { return drawing > 0; }
  };
})();
