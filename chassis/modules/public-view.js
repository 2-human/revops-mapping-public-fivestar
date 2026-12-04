/* hub-chassis M14 public view (since 1.5.0): share a hub page, a page and the pages under it, or a menu section by a link that
 * opens without sign-in, as a copy refreshed after every publish. Graduated from three hubs (one built it, two ported it).
 *
 * Two parts in one file:
 *   HubShare   the share rules: which pages one link shows. No DOM and no storage, so the panel, the capture and
 *              tools/public-refresh.mjs (in its headless hub) all ask the same code. Node can require this file for them.
 *   HubPublic  the capture (the hub drives itself over every page, view and drawer of the set and keeps a cleaned copy),
 *              and the panel (a row at the foot of the menu opens it) for an account the store lets share.
 *
 * A share is { scope, root, exclude }:
 *   page     root is a route: that page alone
 *   tree     root is a route: that page and every page under it in the menu
 *   section  root is a menu section's id (HUB_DATA.nav[].id; an older hub's HUB_DATA.navIds, or the section name as a slug)
 *   exclude  routes left out after the scope is applied
 * The set is worked out again at every capture, so a page added under the root joins at the next publish and a page that left
 * the menu drops out.
 *
 * The rules in data (HUB_DATA.share, schema/hub.data.schema.json), so a gate keeps them private:
 *   never         pages never shared, each with everything under it: never in a set, never offered
 *   neverDrawers  drawer types never captured: their openers become plain text
 *   leaveOut      pages a share of several pages starts without (an admin may tick one back in)
 *   names         the name guard: names of members of the public the data holds (or a function returning them); a copy
 *                 that still holds one is refused, and the panel and the refresh say how many, never which. A function
 *                 that throws or returns no list refuses the copy too
 *
 * The store is the project's: config public.store names a global (default HubAnswers), which is the store or has
 * publicPages() returning it, and may have a ready promise. Its members: admin or canShare (may make, change and turn off
 * a share), who(), subscribe(fn) (fn gets { key: record }), put(key, record, files, oldParts) (uploads the parts, then the
 * manifest, drops parts past the new count, writes the record; returns the record as saved), remove(key, token, parts)
 * (the manifest first). FEATURE.md, "Public view", has the record, the Storage and Firestore rules and the refresh.
 * While a copy is made, Hub.quiet() is true: a store that holds answers or personal input returns nothing then. */
(function (root) {
  /* ─── the share rules ─── */
  var SCOPES = ['page', 'tree', 'section'], POLICY = null;
  function str(x) { return typeof x === 'string' && x.length > 0; }
  function uniq(list) { var seen = {}; return list.filter(function (x) { if (seen[x]) return false; seen[x] = true; return true; }); }
  function slug(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
  function pathOf(route) { return String(route || '').split('?')[0]; }
  /* the hub's rules: HUB_DATA.share in the browser; use(policy) in Node */
  function policy() { return POLICY || (root.HUB_DATA && root.HUB_DATA.share) || {}; }
  function entries(list, key) { return (Array.isArray(list) ? list : []).map(function (x) { return typeof x === 'string' ? { k: x, why: '' } : x && str(x[key]) ? { k: x[key], why: x.why || '' } : null; }).filter(Boolean); }
  /* why a route may never be shared ('never' when the list gives no reason), or '' */
  function denied(route) {
    var p = pathOf(route), hit = entries(policy().never, 'route').filter(function (d) { return p === d.k || p.indexOf(d.k + '/') === 0; })[0];
    return hit ? hit.why || 'never' : '';
  }
  function deniedDrawer(ref) {
    var type = String(ref || '').split(':')[0], hit = entries(policy().neverDrawers, 'type').filter(function (d) { return d.k === type; })[0];
    return hit ? hit.why || 'never' : '';
  }
  /* a record or a rule as a clean rule; null when it is not one. A record of one page written as { route } reads as a page share. */
  function normalize(rec) {
    if (!rec || typeof rec !== 'object') return null;
    var scope = rec.scope || (str(rec.route) ? 'page' : '');
    var r = { scope: scope, root: String(rec.root || rec.route || ''), exclude: uniq((Array.isArray(rec.exclude) ? rec.exclude : []).filter(str)) };
    return SCOPES.indexOf(r.scope) >= 0 && str(r.root) ? r : null;
  }
  /* the index key of a rule: one page has one page share */
  function keyOf(route) { return (String(route).replace(/\//g, '~').replace(/[^A-Za-z0-9_~-]/g, '-') || '~').slice(0, 200); }
  function keyFor(rule) {
    rule = normalize(rule); if (!rule) return '';
    return rule.scope === 'page' ? keyOf(rule.root) : rule.scope === 'tree' ? ('tree' + keyOf(rule.root)).slice(0, 200) : ('sec~' + keyOf(rule.root).replace(/^~/, '')).slice(0, 200);
  }
  /* the key for a rule in an index ({ key: record }): its own key, unless a share of another rule holds that one. Two routes can
   * make the same key ('/a.b' and '/a-b' are both '~a-b'), and a new share must never take over another's record, so it gets
   * the key with '~~2', '~~3' after it. A share of the same rule keeps its key. */
  function freeKey(rule, index) {
    rule = normalize(rule); if (!rule) return '';
    var base = keyFor(rule), k = base, n = 1, same = function (rec) { var r = normalize(rec); return !!r && r.scope === rule.scope && r.root === rule.root; };
    while (index && index[k] && !same(index[k])) k = base.slice(0, 190) + '~~' + (++n);
    return k;
  }
  /* the menu: sections { id, sec, items }, an item { label, route, children? } */
  function sections(nav) { return Array.isArray(nav) ? nav : []; }
  function find(nav, route) {
    var hit = null;
    sections(nav).some(function (s) { return (function walk(list) { return (list || []).some(function (n) { if (n.route === route) { hit = { node: n, section: s }; return true; } return walk(n.children); }); })(s.items); });
    return hit;
  }
  function section(nav, id) { return sections(nav).filter(function (s) { return s.id && s.id === id; })[0] || null; }
  function collect(list, depth, out, seen) {
    (list || []).forEach(function (n) {
      if (!str(n.route)) return;
      if (!seen[n.route]) { seen[n.route] = true; out.push({ route: n.route, title: n.label || n.route, depth: depth }); }
      collect(n.children, depth + 1, out, seen);
    });
    return out;
  }
  /* the hub's menu with its section ids: the section's own id (since 1.5.0), else an older hub's HUB_DATA.navIds in the same
   * order, else the section name as a slug */
  function hubMenu() {
    var H = root.Hub, D = root.HUB_DATA || {}, ids = D.navIds || [];
    var secs = H && H.navSections ? H.navSections() : (D.nav || []);
    return secs.map(function (s, i) { return { id: s.id || ids[i] || slug(s.sec), sec: s.sec || '', items: s.items || [] }; });
  }
  function scopePages(rule, nav) {
    if (rule.scope === 'page') { var hit = find(nav, rule.root); return [{ route: rule.root, title: hit ? hit.node.label : rule.root, depth: 0 }]; }
    if (rule.scope === 'tree') { var at = find(nav, rule.root); return at ? collect([at.node], 0, [], {}) : []; }
    var s = section(nav, rule.root); return s ? collect(s.items, 0, [], {}) : [];
  }
  /* the set: pages (what the link shows), left (left out), denied (never public), known (the root exists) */
  function resolve(rule, nav) {
    rule = normalize(rule);
    if (!rule) return { pages: [], left: [], denied: [], known: false };
    var all = scopePages(rule, nav), out = {};
    rule.exclude.forEach(function (r) { out[r] = true; });
    var ok = all.filter(function (p) { return !denied(p.route); });
    return {
      pages: ok.filter(function (p) { return !out[p.route]; }),
      left: ok.filter(function (p) { return out[p.route]; }),
      denied: all.filter(function (p) { return !!denied(p.route); }).map(function (p) { return { route: p.route, title: p.title, depth: p.depth, why: denied(p.route) }; }),
      known: rule.scope === 'page' ? true : all.length > 0
    };
  }
  function covers(rule, nav, route) { return resolve(rule, nav).pages.some(function (p) { return p.route === route; }); }
  function leaves(rule, nav, route) { return resolve(rule, nav).left.some(function (p) { return p.route === route; }); }
  function title(rule, nav) {
    rule = normalize(rule); if (!rule) return '';
    if (rule.scope === 'section') { var s = section(nav, rule.root); return s ? (s.sec || s.id) : rule.root; }
    var hit = find(nav, rule.root); return hit ? hit.node.label : rule.root;
  }
  /* pages of a share of several pages that start left out (leaveOut); the root of a tree is never left out this way */
  function startOut(rule, nav) {
    var lo = (policy().leaveOut || []).filter(str);
    return scopePages(rule, nav).map(function (p) { return p.route; }).filter(function (r) { return lo.indexOf(r) >= 0 && !(rule.scope === 'tree' && r === rule.root); });
  }
  /* what an admin can share from a page: the page, the page and its sub-pages (when it has any), its menu section. Nothing
   * from a page that is never shared, and no set without a page that may be. */
  function options(route, nav) {
    if (denied(route)) return [];
    var out = [{ scope: 'page', root: route, exclude: [] }], hit = find(nav, route), r;
    if (hit && hit.node.children && hit.node.children.length) { r = { scope: 'tree', root: route, exclude: [] }; r.exclude = startOut(r, nav); out.push(r); }
    if (hit && hit.section.id) { r = { scope: 'section', root: hit.section.id, exclude: [] }; r.exclude = startOut(r, nav); out.push(r); }
    return out.filter(function (o) { return resolve(o, nav).pages.length > 0; });
  }
  function without(rule, route) { rule = normalize(rule); return rule && { scope: rule.scope, root: rule.root, exclude: uniq(rule.exclude.concat([route])) }; }
  function withPage(rule, route) { rule = normalize(rule); return rule && { scope: rule.scope, root: rule.root, exclude: rule.exclude.filter(function (r) { return r !== route; }) }; }
  /* a rule whose root or left-out pages moved (Hub.alias) follows them */
  function follow(rule, alias) {
    rule = normalize(rule); if (!rule) return null;
    var to = function (r) { return (alias && alias[r]) || r; };
    return { scope: rule.scope, root: rule.scope === 'section' ? rule.root : to(rule.root), exclude: uniq(rule.exclude.map(to)) };
  }
  /* the name guard's list: names of two words or more and four characters or more, as a single first name would also match
   * ordinary words. No names rule means no list. A names function that throws, or a rule that gives no list, throws an error
   * with code 'names-list': the guard is a privacy control, so it refuses the copy rather than let it through unchecked. */
  function names(data) {
    var n = policy().names;
    if (n == null) return [];
    if (typeof n === 'function') { try { n = n(data || root.HUB_DATA || {}); } catch (e) { n = null; } }
    if (!Array.isArray(n)) { var err = new Error('the name guard could not read its list of names: share.names failed or gave no list'); err.code = 'names-list'; throw err; }
    return uniq(n.map(function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); }).filter(function (s) { return s.length >= 4 && s.indexOf(' ') > 0; }));
  }
  /* the names from the list a text holds, as whole words, in any case, and with any run of spaces, line breaks or non-breaking
   * spaces (also written as &nbsp; in markup) between the words: data and markup do not keep a name's spacing as the list has it */
  var GAP = '(?:\\s|&nbsp;|&#0*160;|&#x0*a0;)+';
  function piiHits(text, list) {
    if (!text || !list || !list.length) return [];
    return list.filter(function (n) {
      var words = n.split(' ').map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
      return new RegExp('(^|[^\\p{L}\\p{N}])' + words.join(GAP) + '(?![\\p{L}\\p{N}])', 'iu').test(text);
    });
  }
  var Share = { SCOPES: SCOPES, use: function (p) { POLICY = p || null; }, policy: policy, denied: denied, deniedDrawer: deniedDrawer, normalize: normalize, keyOf: keyOf,
    keyFor: keyFor, freeKey: freeKey, hubMenu: hubMenu, resolve: resolve, covers: covers, leaves: leaves, title: title, options: options, without: without, withPage: withPage,
    follow: follow, names: names, piiHits: piiHits, slug: slug };
  root.HubShare = Share;
  if (typeof module !== 'undefined' && module.exports) module.exports = Share;
  if (typeof document === 'undefined' || !root.Hub || !root.Hub.route) return;

  /* ─── the capture and the panel ─── */
  var H = root.Hub, esc = H.esc, t = H.t, S = Share, cfg = H.config || {}, P = cfg.public || {};
  H.labelDefaults({
    pvFoot: 'Public view', pvFootOn: 'Public view: on', pvTitle: 'Public view', pvClose: 'Close',
    pvNone: 'No public link shows this page.', pvNoneTeam: 'No public link shows this page. Only an account that may share can make one.',
    pvNever: 'This page is never shared.', pvNeverLive: 'A public link was made from this page before it was put on the never list. The refresh takes its copy down; turn it off here.',
    pvBlocked: 'This link is down: the refresh took its copy down, as the copy failed a privacy check (the never list or the name guard). Fix the page, then refresh it here, or turn it off.',
    pvAdminOnly: 'Only an account that may share can change these links.',
    pvScope_page: 'this page alone', pvScope_tree: 'a page and the pages under it', pvScope_section: 'a menu section',
    pvPagesN: '{n} page(s)', pvLeftN: '{n} left out', pvViews: '{n} view(s)', pvDrawers: '{n} drawer(s)',
    pvMake_page: 'Share this page…', pvMake_tree: 'Share this page and the {n} under it…', pvMake_section: 'Share the section “{name}” ({all} pages)…',
    pvPickHead: 'Pages in “{title}”', pvPickNote: 'Untick a page to leave it out. A page added here later joins the link at the next publish, unless you leave it out.',
    pvPickGo: 'Make the copy…', pvPickNone: 'At least one page has to stay in.', pvNoPages: 'None of these pages can be shared.',
    pvConfirm: 'The copy of “{title}” holds {pages}: {views} and {drawers}.', pvWillShow: 'The link will show:', pvLeftList: 'Left out: {list}.',
    pvLostList: 'Not in the copy, as the hub did not draw them: {list}.',
    pvWarn: 'Anyone who has this link can open these pages without signing in, and can pass the link on. Check them for personal data (names, email addresses, phone numbers, anything about a person) before you publish.',
    pvTick: 'I checked these pages; anyone with the link may see them.',
    pvPublish: 'Publish', pvCancel: 'Cancel', pvLink: 'Public link (opens on this page)', pvCopy: 'Copy link', pvCopied: 'Copied', pvOpen: 'Open',
    pvSince: 'Public since {at}{by}. Copy refreshed {ref}: {pages}, {views}, {drawers}, {size}.', pvBy: ' (by {by})',
    pvPages: 'Pages…', pvLeave: 'Leave this page out', pvRefresh: 'Refresh the copy now', pvOff: 'Turn this link off',
    pvOffConfirm: 'Turn off “{title}”? The link stops working at once, for every page in it.',
    pvLeftOut: 'Left out of the public link “{title}”.', pvPutBack: 'Put this page back',
    pvDone: 'Published. The link shows the copy; it is refreshed at every publish.', pvGone: 'The link is off.',
    pvBusy: 'A copy is being made. Wait for it to finish.', pvFailed: 'The copy could not be made: {why}',
    pvNamesFound: 'the copy still holds {n} name(s) of members of the public. Leave out the pages that show them, or add their drawers to the never list.',
    pvNamesList: 'the name guard could not read its list of names (share.names failed or gave no list), so the copy was refused.',
    pvAddress: 'the browser stopped the hub changing its address, so the copy could hold the wrong screens. Nothing was published; try again in a minute.',
    pvTooBig: 'one part of the copy is {size}, over the limit.', pvMaking: 'Making the public copy', pvMakingNote: 'The hub walks every page of the set. Stay on this tab.',
    pvProgPage: 'Page {i} of {n}', pvProgDrawer: 'Page {i} of {n}: drawer {j} of {m}', pvProgDone: 'Packing the copy…',
    pvStop: 'Stop', pvStopping: 'Stopping…', pvCancelled: 'Stopped. Nothing was published.'
  });
  H.css('public-view.css');
  var MAX_VIEWS = 40, MAX_DRAWERS = 3000, PART_MAX = 8 * 1024 * 1024, MAX_BYTES = 24 * 1024 * 1024;
  /* the address budget (FEATURE.md, "Walking many screens"): at most max address changes in window ms; a change the browser
   * refused is tried again after wait ms, at most tries times. The checks shorten the waits through HubPublic.pace. */
  var PACE = { max: 100, window: 10500, wait: 3000, tries: 12 };
  /* the record's v (config public.recordVersion): 1, unless the hub's rules already call this shape another version */
  var REC_V = Number.isInteger(P.recordVersion) && P.recordVersion > 0 ? P.recordVersion : 1;
  /* what a copy never holds: the chassis's own controls, the panel, fields and forms, scripts, anything marked data-pv-skip, and
   * the review widget's chrome (Hub.reviewChrome). A button stays only when it opens a drawer or is marked data-pv-keep. */
  var DROP = '.crumbs, .pv-panel, .pv-overlay, .bc-menu, .tk-tools, script, noscript, object, embed, input, textarea, select, form, ' +
    'button:not([data-d]):not([data-pv-keep]), [data-pv-skip], ' + H.reviewChrome;
  var EXTERNAL = /^(https?:|mailto:|tel:)/i;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var all = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var main = function () { return document.getElementById('app-main'); };
  var nav = function () { return S.hubMenu(); };
  var pause = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
  function split(h) {
    h = String(h || '').replace(/^#/, ''); var i = h.indexOf('?'), q = {};
    if (i >= 0) new URLSearchParams(h.slice(i + 1)).forEach(function (v, k) { q[k] = v; });
    return { path: i < 0 ? h : h.slice(0, i), q: q };
  }
  function viewKey(q) { return Object.keys(q).filter(function (k) { return k !== 'd' && k !== 'dt'; }).sort().map(function (k) { return k + '=' + q[k]; }).join('&'); }
  function idOf(path, q) { var k = viewKey(q || {}); return path + (k ? '?' + k : ''); }
  function isRef(d) { return !!d && d.indexOf(':') > 0 && H.drawers().indexOf(d.split(':')[0]) >= 0; }
  function token() { var b = new Uint8Array(16); crypto.getRandomValues(b); return btoa(String.fromCharCode.apply(null, b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function bytes(s) { return new Blob([s]).size; }
  function size(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  /* a short fingerprint: two 32-bit hashes and the length */
  function sig(s) {
    var a = 0x811c9dc5, b = 5381, i, c;
    for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; }
    return s.length + ':' + (a >>> 0).toString(36) + ':' + (b >>> 0).toString(36);
  }
  function titleOf(route) { return (H.titles || {})[route] || (H.navFind(route) || {}).label || route; }
  function shareTitle(rule) { return rule.scope === 'page' ? titleOf(rule.root) : S.title(rule, nav()); }

  /* ─── a build: the hub quiet (no tab memory, so every page starts on its first tab; no review refresh), an address guard, the
   * blocking loader, and on success, error and stop alike the hub back where it was ─── */
  var BUSY = false, STOP = false, OWN = '', LOADER = null, rsTimes = [];
  function cancelled() { var e = new Error(t('pvCancelled')); e.cancelled = true; return e; }
  /* at most PACE.max address changes in PACE.window. A walk runs under Hub.quiet(true, { address: false }), so the chassis
   * writes none while it draws and show() makes the only ones: the count is the whole count. */
  function paced() {
    var now = Date.now(); rsTimes = rsTimes.filter(function (x) { return now - x < PACE.window; });
    if (rsTimes.length < PACE.max) { rsTimes.push(now); return Promise.resolve(); }
    return pause(PACE.window - (now - rsTimes[0]) + 50).then(paced);
  }
  /* one screen: write its address, check the browser took it, then draw. A browser past its budget throws (Firefox, Safari) or
   * ignores the call without a word (Chrome); either way the address still names the last screen, and a draw would copy that
   * one. So the step waits and tries again, and after PACE.tries refusals the copy fails: nothing is made from a wrong screen. */
  function show(path, q) {
    var to = location.pathname + location.search + H.hashFor(path, q), want = new URL(to, location.href).hash, tries = 0;
    var write = function () {
      return paced().then(function () {
        if (STOP) throw cancelled();
        try { history.replaceState(history.state, '', to); } catch (e) { /* refused: the check below sees it */ }
        if (location.hash === want) return;
        if (++tries >= PACE.tries) throw new Error(t('pvAddress'));
        return pause(PACE.wait).then(write);
      });
    };
    return write().then(function () {
      H.render(); OWN = location.href;
      return pause(40);   /* a hook that lays a view out after it is drawn (a chart, a canvas) has its turn */
    });
  }
  /* while a build runs the address is the build's: Back or an address typed in is put back before the chassis sees it */
  function keepAddress(e) { if (!BUSY || location.href === OWN) return; e.stopImmediatePropagation(); try { history.replaceState(history.state, '', OWN); } catch (x) {} }
  window.addEventListener('hashchange', keepAddress, true); window.addEventListener('popstate', keepAddress, true);
  function loaderOn() {
    var o = document.createElement('div');
    o.className = 'pv-overlay'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-labelledby', 'pv-ov-h'); o.tabIndex = -1;
    o.innerHTML = '<div class="pv-ov-box"><p class="pv-ov-h" id="pv-ov-h">' + esc(t('pvMaking')) + '</p><p class="pv-ov-note">' + esc(t('pvMakingNote')) + '</p>' +
      '<p class="pv-ov-p" role="status" aria-live="polite"></p><button type="button" class="btn" data-pv-stop>' + esc(t('pvStop')) + '</button></div>';
    document.body.appendChild(o);
    var b = $('[data-pv-stop]', o);
    var stop = function () { if (STOP) return; STOP = true; b.textContent = t('pvStopping'); b.disabled = true; };
    var key = function (e) { if (e.key === 'Escape' || (e.target === b && (e.key === 'Enter' || e.key === ' '))) stop(); e.preventDefault(); e.stopImmediatePropagation(); };
    var leave = function (e) { e.preventDefault(); e.returnValue = ''; return ''; };
    var click = function (e) { e.preventDefault(); stop(); };
    window.addEventListener('keydown', key, true); window.addEventListener('beforeunload', leave); b.addEventListener('click', click);
    b.focus({ preventScroll: true });
    LOADER = {
      say: function (text) { var p = $('.pv-ov-p', o); if (p) p.textContent = text; if (!o.contains(document.activeElement)) (b.disabled ? o : b).focus({ preventScroll: true }); },
      off: function () { window.removeEventListener('keydown', key, true); window.removeEventListener('beforeunload', leave); b.removeEventListener('click', click); o.remove(); LOADER = null; }
    };
  }
  function session(opts, work) {
    if (BUSY) return Promise.reject(new Error(t('pvBusy')));
    var kq = Object.assign({}, H.state.query); delete kq.d; delete kq.dt;
    var keep = H.state.path ? H.hashFor(H.state.path, kq) : (location.hash || '#'), was = H.quiet();
    var say = function (x) {
      if (opts.progress) opts.progress(x);
      if (LOADER) LOADER.say(x.done ? t('pvProgDone') : x.drawers ? t('pvProgDrawer', { i: x.page, n: x.pages, j: x.drawer, m: x.drawers }) : t('pvProgPage', { i: x.page, n: x.pages }));
    };
    STOP = false; BUSY = true; OWN = location.href; document.documentElement.setAttribute('data-pv-busy', ''); H.quiet(true, { address: false });
    if (opts.loader) loaderOn();
    function restore() {
      try { if (H.state.d) H.close(); } finally {
        H.quiet(was); BUSY = false; STOP = false; document.documentElement.removeAttribute('data-pv-busy');
        try { history.replaceState(history.state, '', location.pathname + location.search + keep); } catch (e) {}
        try { H.render(); var m = main(); if (m) m.scrollTop = 0; } finally { if (LOADER) LOADER.off(); }
      }
    }
    return Promise.resolve().then(function () { if (H.state.d) H.close(); return work(say); })
      .then(function (x) { restore(); return x; }, function (e) { restore(); throw e; });
  }

  /* main as drawn, without the crumbs and the panel */
  function grabMain() { var c = main().cloneNode(true); all('.crumbs, .pv-panel', c).forEach(function (e) { e.remove(); }); return c.innerHTML; }
  /* an embedded page that is a file travels inside the copy, boxed in (the page frame, M9) */
  function inlineFrames(html) {
    if (html.indexOf('<iframe') < 0) return Promise.resolve(html);
    var tp = document.createElement('template'); tp.innerHTML = html;
    var frames = all('iframe[src]', tp.content).filter(function (f) { return !/^(https?:)?\/\//i.test(f.getAttribute('src')); });
    if (!frames.length) return Promise.resolve(html);
    return Promise.all(frames.map(function (f) {
      var src = f.getAttribute('src'), inline = window.HUB_EMBEDS && window.HUB_EMBEDS[src.split('?')[0]];
      return (inline ? Promise.resolve(inline) : fetch(src).then(function (r) { return r.ok ? r.text() : ''; }, function () { return ''; }))
        .then(function (doc) { if (doc) { f.removeAttribute('src'); f.removeAttribute('loading'); f.setAttribute('srcdoc', doc); } else f.remove(); });
    })).then(function () { var w = document.createElement('div'); w.appendChild(tp.content); return w.innerHTML; });
  }

  /* ─── one page's copy: every view of the page its own links lead to (?tab= and the rest; at most MAX_VIEWS) and every drawer
   * those views open, each with all its tabs, cleaned (cleanPage). A link to another hub page keeps a neutral marker
   * (data-pv-route, data-pv-q) that compose() makes live or plain text once the set is known. ctx: { say, page, pages,
   * strict, cache (drawers walked in this build), budget ({ seen, n }: MAX_DRAWERS across the build), base (a copy to add to) } ─── */
  function walkPage(route, extra, ctx) {
    var base = ctx.base, cache = ctx.cache, budget = ctx.budget;
    var copy = base || { route: route, title: titleOf(route), takenAt: new Date().toISOString(), first: '', views: {}, order: [], alias: {}, drawers: {}, outRefs: [], skip: [], sig: {}, refs: {}, asked: 0 };
    var queue = [], queued = {}, refs = [], refSeen = {}, outSeen = {}, seen = {}, fresh = [], n = copy.asked;
    copy.order.forEach(function (k) { queued[k] = true; seen[k] = true; });
    Object.keys(copy.alias).forEach(function (k) { queued[k] = true; seen[k] = true; });
    copy.skip.forEach(function (k) { queued[k] = true; });
    Object.keys(copy.drawers).forEach(function (r) { refSeen[r] = true; });
    copy.outRefs.forEach(function (k) { outSeen[k] = true; });
    var want = function (q) {
      q = Object.assign({}, q); delete q.d; delete q.dt;
      var id = idOf(route, q); if (queued[id]) return;
      queued[id] = true;
      if (n >= MAX_VIEWS) { copy.skip.push(id); return; }
      n++; queue.push(q);
    };
    var ref = function (d) { if (!isRef(d) || refSeen[d]) return; refSeen[d] = true; if (!S.deniedDrawer(d)) refs.push(d); };
    if (!base) want({});
    (extra || []).forEach(function (id) { var s = split(id); if (s.path === route) want(s.q); });
    function scan(html) {
      var tp = document.createElement('template'), got = [], has = {};
      var use = function (d) { if (isRef(d) && !S.deniedDrawer(d) && !has[d]) { has[d] = true; got.push(d); } ref(d); };
      tp.innerHTML = html;
      all('[data-d]', tp.content).forEach(function (el) { use(el.getAttribute('data-d')); });
      all('a[href^="#"]', tp.content).forEach(function (a) {
        var s = split(a.getAttribute('href')); if (s.path.charAt(0) !== '/') return;
        if (s.q.d) use(s.q.d);
        if (s.path === route) { want(s.q); return; }
        var id = idOf(s.path, s.q); if (!outSeen[id]) { outSeen[id] = true; copy.outRefs.push(id); }
      });
      return got;
    }
    function step(i) {
      if (i >= queue.length) return Promise.resolve();
      if (STOP) return Promise.reject(cancelled());
      var q = queue[i], asked = idOf(route, q);
      ctx.say({ page: ctx.page, pages: ctx.pages });
      return show(route, q).then(function () {
        if ($('.notfound', main()) || H.state.path !== route) {
          if (ctx.strict && !base && i === 0) throw new Error(t('pvNoPages'));
          copy.skip.push(asked); return step(i + 1);
        }
        var key = idOf(H.state.path, H.state.query), html = grabMain();
        if (key !== asked) copy.alias[asked] = key;
        if (!seen[key]) {
          seen[key] = true;
          var fp = sig(html), same = copy.order.filter(function (k) { return copy.sig[k] === fp; })[0], opens = scan(html);
          if (same != null) copy.alias[key] = same; else { copy.views[key] = html; copy.sig[key] = fp; copy.refs[key] = opens; copy.order.push(key); fresh.push(key); }
        }
        if (!copy.first) copy.first = key;
        return step(i + 1);
      });
    }
    var take = function (r) { if (budget.seen[r]) return true; if (budget.n >= MAX_DRAWERS) return false; budget.seen[r] = true; budget.n++; return true; };
    /* drawers open by reference: the walk writes no address of the chassis's, so none spends the address budget */
    function drawers() {
      var list = refs.filter(take), walked = list.filter(function (r) { return !cache[r]; }), j = 0;
      var at = function (x) { return { page: ctx.page, pages: ctx.pages, drawer: x, drawers: walked.length }; };
      if (walked.length) ctx.say(at(0));
      return list.reduce(function (p, r) {
        return p.then(function () {
          if (STOP) throw cancelled();
          if (cache[r]) { copy.drawers[r] = cache[r]; return; }
          if (++j % 25 === 0) { ctx.say(at(j)); return pause(0).then(function () { if (STOP) throw cancelled(); one(r); }); }
          one(r);
        });
      }, Promise.resolve()).then(function () { if (H.state.d) H.close(); });
    }
    function one(r) { var item = drawerItem(r); if (item) copy.drawers[r] = cache[r] = item; }
    return step(0).then(function () { copy.asked = n; return drawers(); }).then(function () {
      if (STOP) throw cancelled();
      return Promise.all(fresh.map(function (k) { return inlineFrames(copy.views[k]).then(function (h) { copy.views[k] = h; }); }));
    }).then(function () { fresh.forEach(function (k) { copy.views[k] = cleanPage(copy.views[k]); }); return copy; });
  }
  /* one drawer as the hub draws it, every tab, cleaned; null when the hub does not open it */
  function drawerItem(r) {
    if (H.open(r) === false) return null;
    var dr = document.getElementById('app-drawer'), body = document.getElementById('drawer-body');
    var tabs = all('.dtabs [data-dt]', body).map(function (b) { return [b.getAttribute('data-dt'), b.textContent]; });
    var item = { title: document.getElementById('drawer-title').textContent, sub: cleanPage(document.getElementById('drawer-sub').innerHTML), wide: dr.classList.contains('xwide') ? 'x' : dr.classList.contains('wide'), tabs: [] };
    if (!tabs.length) tabs = [['info', '']];
    tabs.forEach(function (tb) {
      if (tabs.length > 1) H.tab(tb[0]);
      var panel = document.getElementById('dpanel');
      item.tabs.push([tb[0], tb[1], cleanPage(panel ? panel.innerHTML : '')]);
    });
    return item;
  }
  /* the view ids a page of the set lacks that other pages of the set link to (a further walk takes them) */
  function missing(copies, IN) {
    var out = {};
    Object.keys(copies).forEach(function (r) {
      copies[r].outRefs.forEach(function (id) {
        var p = id.split('?')[0], c = copies[p]; if (!IN[p] || !c) return;
        if (c.views[id] != null || c.alias[id] != null || c.skip.indexOf(id) >= 0) return;
        out[p] = out[p] || []; if (out[p].indexOf(id) < 0) out[p].push(id);
      });
    });
    return out;
  }

  /* ─── capture(rule, opts): a copy of every page of the set, then compose, then the name guard. opts: a progress function, or
   * { progress, loader }. Resolves to { rule, data, files: [manifest, part 1, …], bytes, largest, pages, views, drawers, parts }. ─── */
  function capture(ruleIn, opts) {
    opts = typeof opts === 'function' ? { progress: opts } : (opts || {});
    var rule = S.normalize(typeof ruleIn === 'string' ? { route: ruleIn } : ruleIn);
    if (!rule) return Promise.reject(new Error(t('pvNoPages')));
    var set = S.resolve(rule, nav()).pages;
    if (!set.length) return Promise.reject(new Error(t('pvNoPages')));
    var IN = {}, copies = {}, cache = {}, budget = { seen: {}, n: 0 };
    set.forEach(function (p) { IN[p.route] = true; });
    return session(opts, function (say) {
      var walk = function (routes, extra, round) {
        return routes.reduce(function (p, route, i) {
          return p.then(function () {
            return walkPage(route, extra ? extra[route] : [], { say: say, page: i + 1, pages: routes.length, strict: rule.scope === 'page' && round === 0, base: copies[route] || null, cache: cache, budget: budget })
              .then(function (c) { copies[route] = c; });
          });
        }, Promise.resolve());
      };
      var last = '';
      var more = function (round) {
        var need = missing(copies, IN), routes = set.map(function (p) { return p.route; }).filter(function (r) { return need[r]; }), key = JSON.stringify(need);
        if (!routes.length || key === last) return null;
        last = key;
        return walk(routes, need, round).then(function () { return more(round + 1); });
      };
      return walk(set.map(function (p) { return p.route; }), null, 0).then(function () { return more(1); }).then(function () { say({ done: true }); });
    }).then(function () { return guard(compose(rule, copies)); });
  }
  /* the name guard: a copy that still holds a name from the list is refused; the error gives the count, never the names. A
   * list that cannot be read refuses the copy too. */
  function guard(out) {
    var list;
    try { list = S.names(); } catch (x) { var bad = new Error(t('pvNamesList')); bad.code = 'names-list'; throw bad; }
    if (!list.length) return out;
    var text = out.files.join('\n'), tp = document.createElement('template'), plain = [];
    Object.keys(out.data.views).forEach(function (k) { tp.innerHTML = out.data.views[k]; plain.push(tp.content.textContent); });
    Object.keys(out.data.drawers).forEach(function (r) { var it = out.data.drawers[r]; plain.push(it.title); tp.innerHTML = it.sub || ''; plain.push(tp.content.textContent); it.tabs.forEach(function (tb) { tp.innerHTML = tb[2]; plain.push(tp.content.textContent); }); });
    var hits = S.piiHits(text + '\n' + plain.join('\n'), list);
    if (hits.length) { var e = new Error(t('pvNamesFound', { n: hits.length })); e.code = 'names'; e.count = hits.length; throw e; }
    return out;
  }

  /* ─── compose: the copies of the set's pages as one share; menu and order from HubShare, each marker made live (data-pv,
   * data-pd) or plain text against what the share holds; then the files ─── */
  function compose(rule, by) {
    var set = S.resolve(rule, nav()).pages, IN = {}, pool = {};
    set.forEach(function (p) { IN[p.route] = true; });
    var data = { v: 2, scope: rule.scope, title: shareTitle(rule), takenAt: '', first: '', menu: [], views: {}, alias: {}, drawers: {}, order: [] };
    set.forEach(function (p) {
      var c = by[p.route]; if (!c) return;
      if (!data.takenAt || c.takenAt < data.takenAt) data.takenAt = c.takenAt;
      c.order.forEach(function (k) { if (IN[k.split('?')[0]] && data.views[k] == null) { data.views[k] = c.views[k]; data.order.push(k); } });
      Object.keys(c.alias).forEach(function (k) { if (data.alias[k] == null) data.alias[k] = c.alias[k]; });
      Object.keys(c.drawers).forEach(function (r) { var it = c.drawers[r]; if (!pool[r]) pool[r] = { title: it.title, sub: it.sub, wide: it.wide, tabs: it.tabs.map(function (tb) { return tb.slice(); }) }; });
      if (c.first) data.menu.push({ route: p.route, title: titleOf(p.route), depth: p.depth, first: c.first });
    });
    if (!data.menu.length) throw new Error(t('pvNoPages'));
    var used = [], got = {};
    data.order.forEach(function (k) { var c = by[k.split('?')[0]]; ((c && c.refs[k]) || []).forEach(function (d) { if (!got[d]) { got[d] = true; used.push(d); } }); });
    used.slice(0, MAX_DRAWERS).forEach(function (r) { if (pool[r]) data.drawers[r] = pool[r]; });
    data.takenAt = data.takenAt || new Date().toISOString();
    finish(data);
    return packed(data, rule);
  }
  function finish(data) {
    var VIEWS = {}, DR = data.drawers, FIRST = {};
    var resolveView = function (k) { for (var n = 0; n < 6 && data.views[k] == null && data.alias[k] != null && data.alias[k] !== k; n++) k = data.alias[k]; return data.views[k] != null ? k : null; };
    data.order.forEach(function (k) { VIEWS[k] = k; });
    Object.keys(data.alias).forEach(function (k) { var to = resolveView(k); if (to != null) VIEWS[k] = to; });
    data.menu.forEach(function (p) { FIRST[p.route] = VIEWS[p.first] || p.first; });
    var viewFor = function (path, q) { return FIRST[path] ? (VIEWS[idOf(path, q)] || FIRST[path]) : null; };
    var target = function (h, self) {
      var s = h.charAt(0) === '#' ? split(h) : null;
      if (!s || s.path.charAt(0) !== '/') return null;
      var v = viewFor(s.path, s.q), out = [];
      if (s.q.d) {
        if (v && v !== self && s.path !== (self || '').split('?')[0]) out.push(['data-pv', v]);
        if (DR[s.q.d]) out.push(['data-pd', s.q.d]);
        return out.length ? out : null;
      }
      return v ? [['data-pv', v]] : null;
    };
    data.order.forEach(function (k) { data.views[k] = linkHtml(data.views[k], function (h) { return target(h, k); }, DR); });
    Object.keys(DR).forEach(function (r) {
      var it = DR[r], link = function (h) { return linkHtml(h, function (x) { return target(x, null); }, DR); };
      it.sub = link(it.sub); it.tabs = it.tabs.map(function (tb) { return [tb[0], tb[1], link(tb[2])]; });
    });
    var alias = {}; Object.keys(VIEWS).forEach(function (k) { if (VIEWS[k] !== k) alias[k] = VIEWS[k]; }); data.alias = alias;
    data.menu.forEach(function (p) { p.first = FIRST[p.route]; });
    data.first = data.menu[0].first;
  }
  function unlink(a) {
    var s = document.createElement('span');
    ['class', 'data-pd', 'data-pv', 'title'].forEach(function (n) { if (a.hasAttribute(n)) s.setAttribute(n, a.getAttribute(n)); });
    s.classList.add('pv-text');
    while (a.firstChild) s.appendChild(a.firstChild);
    a.replaceWith(s);
  }
  /* every link: an external one opens a new tab; a hub link becomes what target says, or plain text */
  function cleanLinks(r, target) {
    all('a', r).forEach(function (a) {
      var h = a.getAttribute('href') || '';
      if (a.hasAttribute('data-pv-route')) {
        var mq = a.getAttribute('data-pv-q'); h = '#' + a.getAttribute('data-pv-route') + (mq ? '?' + mq : '');
        a.removeAttribute('data-pv-route'); a.removeAttribute('data-pv-q');
      } else if (EXTERNAL.test(h.trim())) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); return; }
      var to = target ? target(h) : null;
      if (to) { a.removeAttribute('href'); a.removeAttribute('target'); to.forEach(function (x) { a.setAttribute(x[0], x[1]); }); a.setAttribute('tabindex', '0'); if (!a.getAttribute('role')) a.setAttribute('role', 'button'); return; }
      unlink(a);
    });
  }
  /* the cleaning that does not depend on the share: DROP, event attributes, javascript: addresses, comment ids, the review
   * widget's state classes (the element stays); a hub link keeps its page and query as a marker; an embedded page keeps only
   * its external links and runs boxed in */
  function cleanPage(html) {
    var tp = document.createElement('template'); tp.innerHTML = html || ''; var r = tp.content;
    all(DROP, r).forEach(function (e) { e.remove(); });
    all('*', r).forEach(function (el) {
      Array.prototype.slice.call(el.attributes).forEach(function (a) {
        var n = a.name.toLowerCase();
        if (/^on/.test(n) || /^data-(comment-|rw-|review-)/.test(n) || n === 'contenteditable') el.removeAttribute(a.name);
        else if ((n === 'href' || n === 'src' || n === 'action' || n === 'formaction' || n === 'xlink:href') && /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
      });
      if (el.classList && el.classList.length) { H.reviewState.forEach(function (c) { el.classList.remove(c); }); if (!el.classList.length) el.removeAttribute('class'); }
    });
    all('a', r).forEach(function (a) {
      var h = a.getAttribute('href') || '';
      if (EXTERNAL.test(h.trim())) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); return; }
      var s = h.charAt(0) === '#' ? split(h) : null; if (!s || s.path.charAt(0) !== '/') return;
      var qi = h.indexOf('?');
      a.removeAttribute('href'); a.setAttribute('data-pv-route', s.path); if (qi >= 0 && qi < h.length - 1) a.setAttribute('data-pv-q', h.slice(qi + 1));
    });
    all('iframe[srcdoc]', r).forEach(function (f) {
      var doc = new DOMParser().parseFromString(f.getAttribute('srcdoc'), 'text/html');
      all('script', doc).forEach(function (e) { e.remove(); });
      cleanLinks(doc, null);
      f.setAttribute('srcdoc', '<!DOCTYPE html>' + doc.documentElement.outerHTML);
      f.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
    });
    var w = document.createElement('div'); w.appendChild(r); return w.innerHTML;
  }
  /* a cleaned piece against the share: a drawer opener whose drawer the share holds becomes data-pd */
  function linkHtml(html, target, DR) {
    var tp = document.createElement('template'); tp.innerHTML = html || ''; var r = tp.content;
    all('[data-d]', r).forEach(function (el) {
      var d = el.getAttribute('data-d'); el.removeAttribute('data-d');
      if (DR[d]) { el.setAttribute('data-pd', d); if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0'); } else el.removeAttribute('tabindex');
    });
    cleanLinks(r, target);
    var w = document.createElement('div'); w.appendChild(r); return w.innerHTML;
  }
  /* the files: the manifest (menu, where each view and drawer is) and parts of at most PART_MAX, views first. gen, in the
   * manifest and every part, lets view.html see a part of a newer copy and read the manifest again. */
  function packed(data, rule) {
    var man = { v: 2, scope: data.scope, title: data.title, takenAt: data.takenAt, first: data.first, menu: data.menu, alias: data.alias, views: {}, drawers: {}, parts: 0 };
    var parts = [], cur = null, curSize = 0;
    var add = function (kind, id, val) {
      var n = bytes(JSON.stringify(val));
      if (!cur || curSize + n > PART_MAX) { cur = { views: {}, drawers: {} }; parts.push(cur); curSize = 0; }
      cur[kind][id] = val; curSize += n; man[kind][id] = parts.length;
    };
    data.order.forEach(function (k) { add('views', k, data.views[k]); });
    Object.keys(data.drawers).forEach(function (r) { add('drawers', r, data.drawers[r]); });
    man.parts = parts.length;
    var body = parts.map(function (p) { return JSON.stringify(p); });
    man.gen = sig(JSON.stringify(man) + '\u0000' + body.join('\u0000'));
    var files = [JSON.stringify(man)].concat(body.map(function (b) { return '{"gen":' + JSON.stringify(man.gen) + ',' + b.slice(1); }));
    var sizes = files.map(bytes);
    return { rule: rule, data: data, files: files, bytes: sizes.reduce(function (a, b) { return a + b; }, 0), largest: Math.max.apply(null, sizes),
      pages: data.menu.length, views: data.order.length, drawers: Object.keys(data.drawers).length, parts: files.length };
  }

  /* ─── the panel: a row at the foot of the menu opens it at the top of the page ─── */
  var STORE = null, PUBS = {}, PANEL = null, FOOT = null;
  function admin() { return !!(STORE && (STORE.admin || STORE.canShare)); }
  function here() { var p = H.state.path; return p && H.match(p) && main() && !$('.notfound', main()) ? p : ''; }
  function shares() { return Object.keys(PUBS).map(function (k) { var rec = PUBS[k], rule = S.normalize(rec); return rule ? { key: k, rec: rec, rule: rule, set: S.resolve(rule, nav()) } : null; }).filter(Boolean); }
  function findShare(rule, list) { return (list || shares()).filter(function (s) { return s.rule.scope === rule.scope && s.rule.root === rule.root; })[0] || null; }
  function link(tok, route) { return location.origin + location.pathname.replace(/[^/]*$/, '') + 'view.html#' + tok + (route || ''); }
  function stamp(n) { return n ? H.fmt.day(new Date(n).toISOString()) + ' ' + new Date(n).toTimeString().slice(0, 5) : ''; }
  function btn(attr, label, cls) { return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" ' + attr + '>' + esc(label) + '</button>'; }
  function pages(n) { return t('pvPagesN', { n: n }); }
  function drawFoot() {
    if (!STORE) return;
    var p = here(), on = !!p && shares().some(function (s) { return s.set.pages.some(function (x) { return x.route === p; }); });
    if (!FOOT) FOOT = H.foot('');
    FOOT.innerHTML = '<button type="button" class="linkbtn pv-foot" data-public aria-expanded="' + (PANEL ? 'true' : 'false') + '"' + (p ? '' : ' disabled') + '>' + esc(t(on ? 'pvFootOn' : 'pvFoot')) + '</button>';
  }
  function drawPanel() {
    if (BUSY) return;
    all('.pv-panel', main()).forEach(function (e) { e.remove(); });
    var p = here();
    if (PANEL && PANEL.route !== p) PANEL = PANEL.mode === 'idle' && p ? { route: p, mode: 'idle' } : null;
    drawFoot();
    if (!PANEL || !STORE) return;
    var html = panelHtml(p, shares()), cr = $(':scope > .crumbs', main());
    if (cr) cr.insertAdjacentHTML('afterend', html); else main().insertAdjacentHTML('afterbegin', html);
  }
  function panelHtml(route, list) {
    var h = '<div class="pv-panel" role="region" aria-label="' + esc(t('pvTitle')) + '"><div class="pv-head"><h2>' + esc(t('pvTitle')) + '</h2>' + btn('data-pv-close', t('pvClose'), 'pv-x') + '</div>';
    if (PANEL.msg) h += '<p class="pv-msg" role="status">' + esc(PANEL.msg) + '</p>';
    if (PANEL.mode === 'busy') return h + '<p class="hint">' + esc(t('pvBusy')) + '</p></div>';
    if (PANEL.mode === 'pick') return h + pickHtml() + '</div>';
    if (PANEL.mode === 'confirm') return h + confirmHtml() + '</div>';
    if (S.denied(route)) {
      /* a share rooted here from before the page joined the never list: no other page's panel shows it, so it is turned off here */
      var stuck = list.filter(function (s) { return s.rule.scope !== 'section' && s.rule.root === route; });
      return h + '<p class="hint">' + esc(t('pvNever')) + '</p>' + stuck.map(function (s) {
        return '<div class="pv-share"><p class="pv-warn">' + esc(t('pvNeverLive')) + '</p>' + (admin() ? '<div class="pv-do">' + btn('data-pv-off="' + esc(s.key) + '"', t('pvOff'), 'pv-off') + '</div>' : '') + '</div>';
      }).join('') + '</div>';
    }
    var on = list.filter(function (s) { return s.set.pages.some(function (p) { return p.route === route; }); });
    var off = list.filter(function (s) { return s.set.left.some(function (p) { return p.route === route; }); });
    on.forEach(function (s) {
      var r = s.rec, url = link(r.token, route), many = s.rule.scope !== 'page';
      h += '<div class="pv-share"><p><b>' + esc(r.title || shareTitle(s.rule)) + '</b> <span class="hint">' + esc(t('pvScope_' + s.rule.scope)) + ' · ' + esc(pages(s.set.pages.length)) + (s.set.left.length ? ' · ' + esc(t('pvLeftN', { n: s.set.left.length })) : '') + '</span></p>' +
        '<label class="pv-link"><span>' + esc(t('pvLink')) + '</span><input type="text" readonly value="' + esc(url) + '" data-pv-url="' + esc(s.key) + '"></label>' +
        '<div class="pv-do">' + btn('data-pv-copy="' + esc(s.key) + '"', t('pvCopy')) + '<a class="btn" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(t('pvOpen')) + '</a></div>' +
        (r.blocked ? '<p class="pv-warn">' + esc(t('pvBlocked')) + '</p>' : '') +
        '<p class="hint">' + esc(t('pvSince', { at: stamp(r.at), by: r.by ? t('pvBy', { by: r.by }) : '', ref: stamp(r.refreshedAt), pages: pages(r.pages || 1), views: t('pvViews', { n: r.views || 0 }), drawers: t('pvDrawers', { n: r.drawers || 0 }), size: size(r.bytes || 0) })) + '</p>' +
        (admin() ? '<div class="pv-do">' + (many ? btn('data-pv-pages="' + esc(s.key) + '"', t('pvPages')) : '') + (many && s.set.pages.length > 1 ? btn('data-pv-leave="' + esc(s.key) + '"', t('pvLeave')) : '') +
          btn('data-pv-refresh="' + esc(s.key) + '"', t('pvRefresh')) + btn('data-pv-off="' + esc(s.key) + '"', t('pvOff'), 'pv-off') + '</div>' : '') + '</div>';
    });
    off.forEach(function (s) { h += '<div class="pv-share"><p>' + esc(t('pvLeftOut', { title: s.rec.title || shareTitle(s.rule) })) + '</p>' + (admin() ? '<div class="pv-do">' + btn('data-pv-back="' + esc(s.key) + '"', t('pvPutBack')) + '</div>' : '') + '</div>'; });
    if (!on.length && !off.length) h += '<p class="hint">' + esc(t(admin() ? 'pvNone' : 'pvNoneTeam')) + '</p>';
    if (!admin()) return h + (on.length ? '<p class="hint">' + esc(t('pvAdminOnly')) + '</p>' : '') + '</div>';
    var opts = S.options(route, nav()).filter(function (o) { return !findShare(o, list); });
    PANEL.opts = opts;
    if (opts.length) h += '<div class="pv-do pv-make">' + opts.map(function (o, i) { var n = S.resolve(o, nav()).pages.length + o.exclude.length; return btn('data-pv-make="' + i + '"', t('pvMake_' + o.scope, { n: n - 1, all: n, name: S.title(o, nav()) }), i === 0 && !on.length ? 'pv-go' : ''); }).join('') + '</div>';
    return h + '</div>';
  }
  function pickHtml() {
    var rule = PANEL.rule, out = {}, every = S.resolve({ scope: rule.scope, root: rule.root, exclude: [] }, nav()).pages;
    rule.exclude.forEach(function (r) { out[r] = true; });
    return '<p><b>' + esc(t('pvPickHead', { title: shareTitle(rule) })) + '</b></p><p class="hint">' + esc(t('pvPickNote')) + '</p>' +
      '<ul class="pv-pick">' + every.map(function (p) { return '<li style="--d:' + p.depth + '"><label><input type="checkbox" data-pv-page="' + esc(p.route) + '"' + (out[p.route] ? '' : ' checked') + '> ' + esc(titleOf(p.route)) + '</label></li>'; }).join('') + '</ul>' +
      '<div class="pv-do">' + btn('data-pv-capture', t('pvPickGo'), 'pv-go') + btn('data-pv-cancel', t('pvCancel')) + '</div>';
  }
  /* the pages the copy holds, as made; a page of the set that the walk could not draw is named apart */
  function confirmHtml() {
    var c = PANEL.cap, set = S.resolve(c.rule, nav()), got = {};
    c.data.menu.forEach(function (p) { got[p.route] = true; });
    var lost = set.pages.filter(function (p) { return !got[p.route]; });
    return '<p>' + esc(t('pvConfirm', { title: shareTitle(c.rule), pages: pages(c.pages), views: t('pvViews', { n: c.views }), drawers: t('pvDrawers', { n: c.drawers }) })) + ' <span class="hint">(' + esc(size(c.bytes)) + ')</span></p>' +
      '<p>' + esc(t('pvWillShow')) + '</p><ul class="pv-list">' + c.data.menu.map(function (p) { return '<li>' + esc(titleOf(p.route)) + '</li>'; }).join('') + '</ul>' +
      (lost.length ? '<p class="pv-warn pv-lost">' + esc(t('pvLostList', { list: lost.map(function (p) { return titleOf(p.route); }).join(', ') })) + '</p>' : '') +
      (set.left.length ? '<p class="hint">' + esc(t('pvLeftList', { list: set.left.map(function (p) { return titleOf(p.route); }).join(', ') })) + '</p>' : '') +
      '<p class="pv-warn">' + esc(t('pvWarn')) + '</p><label class="pv-tick"><input type="checkbox" data-pv-tick> ' + esc(t('pvTick')) + '</label>' +
      '<div class="pv-do">' + btn('data-pv-publish disabled', t('pvPublish'), 'pv-go') + btn('data-pv-cancel', t('pvCancel')) + '</div>';
  }
  function fail(route, e) {
    if (e && e.cancelled) PANEL = { route: route, mode: 'idle', msg: t('pvCancelled') };
    else { if (window.console) console.error('[public-view]', e && e.code === 'names' ? 'name guard: ' + e.count : e); PANEL = { route: route, mode: 'idle', msg: t('pvFailed', { why: (e && e.message) || String(e) }) }; }
    drawPanel();
  }
  function start(route, rule, key) {
    return capture(rule, { loader: true }).then(function (c) {
      if (c.largest > MAX_BYTES) throw new Error(t('pvTooBig', { size: size(c.largest) }));
      PANEL = { route: route, mode: 'confirm', cap: c, key: key || null }; drawPanel();
      var p = $('.pv-panel', main()); if (p) { p.scrollIntoView({ block: 'nearest' }); var tk = $('[data-pv-tick]', p); if (tk) tk.focus({ preventScroll: true }); }
    }, function (e) { fail(route, e); });
  }
  /* the record (FEATURE.md, "Public view"): the rule, who and when, what the copy holds; the token stays for the life of the share.
   * A new share takes a key no share of another rule holds. */
  function put(route, c, key) {
    key = key || S.freeKey(c.rule, PUBS);
    var old = PUBS[key] || null, now = Date.now();
    var r = { v: REC_V, scope: c.rule.scope, root: c.rule.root, exclude: c.rule.exclude, title: c.data.title, token: old ? old.token : token(), by: old ? old.by || '' : (STORE.who ? STORE.who() || '' : ''), at: old ? old.at : now,
      refreshedAt: now, pages: c.pages, parts: c.parts, views: c.views, drawers: c.drawers, bytes: c.bytes };
    PANEL = { route: route, mode: 'busy' }; drawPanel();
    return Promise.resolve(STORE.put(key, r, c.files, old ? (old.parts || 1) : 0)).then(function (saved) { PUBS[key] = saved || r; PANEL = { route: route, mode: 'idle', msg: t('pvDone') }; drawPanel(); }, function (e) { fail(route, e); });
  }
  document.addEventListener('change', function (e) { var tk = e.target.closest && e.target.closest('[data-pv-tick]'); if (!tk) return; var b = $('[data-pv-publish]', main()); if (b) b.disabled = !tk.checked; });
  document.addEventListener('click', function (e) {
    var c = e.target.closest && e.target.closest('[data-public], [data-pv-close], [data-pv-make], [data-pv-capture], [data-pv-publish], [data-pv-cancel], [data-pv-copy], [data-pv-pages], [data-pv-leave], [data-pv-back], [data-pv-refresh], [data-pv-off]');
    if (!c || !STORE || BUSY) return;
    e.preventDefault();
    var route = here(); if (!route) return;
    var a = function (n) { return c.getAttribute(n); }, rule = function (k) { return S.normalize(PUBS[k]); };
    if (c.hasAttribute('data-public')) { PANEL = PANEL ? null : { route: route, mode: 'idle' }; drawPanel(); var f = $('.pv-panel h2', main()); if (f) { f.tabIndex = -1; f.focus(); } return; }
    if (c.hasAttribute('data-pv-close')) { PANEL = null; drawPanel(); var fb = $('[data-public]'); if (fb) fb.focus(); return; }
    if (c.hasAttribute('data-pv-cancel')) { PANEL = { route: route, mode: 'idle' }; drawPanel(); return; }
    if (c.hasAttribute('data-pv-copy')) {
      var u = $('[data-pv-url="' + CSS.escape(a('data-pv-copy')) + '"]', main()); if (!u) return;
      var flash = function () { c.textContent = t('pvCopied'); H.say(t('pvCopied')); setTimeout(function () { c.textContent = t('pvCopy'); }, 1400); };
      if (navigator.clipboard) navigator.clipboard.writeText(u.value).then(flash, function () { u.select(); }); else u.select();
      return;
    }
    if (!admin()) return;
    if (c.hasAttribute('data-pv-make')) { var o = PANEL && PANEL.opts && PANEL.opts[+a('data-pv-make')]; if (!o) return; if (o.scope === 'page') start(route, o); else { PANEL = { route: route, mode: 'pick', rule: o }; drawPanel(); } return; }
    if (c.hasAttribute('data-pv-pages')) { var pr = rule(a('data-pv-pages')); if (pr) { PANEL = { route: route, mode: 'pick', rule: pr, key: a('data-pv-pages') }; drawPanel(); } return; }
    if (c.hasAttribute('data-pv-capture') && PANEL && PANEL.rule) {
      var ex = all('[data-pv-page]', main()).filter(function (x) { return !x.checked; }).map(function (x) { return x.getAttribute('data-pv-page'); });
      var next = { scope: PANEL.rule.scope, root: PANEL.rule.root, exclude: ex };
      if (!S.resolve(next, nav()).pages.length) { PANEL.msg = t('pvPickNone'); drawPanel(); return; }
      start(route, next, PANEL.key); return;
    }
    if (c.hasAttribute('data-pv-publish')) { if (PANEL && PANEL.cap) { var ex0 = findShare(PANEL.cap.rule); put(route, PANEL.cap, PANEL.key && PUBS[PANEL.key] ? PANEL.key : ex0 ? ex0.key : null); } return; }
    if (c.hasAttribute('data-pv-refresh')) { var k1 = a('data-pv-refresh'); if (rule(k1)) start(route, rule(k1), k1); return; }
    if (c.hasAttribute('data-pv-leave')) { var k2 = a('data-pv-leave'), lr = rule(k2) && S.without(rule(k2), route); if (lr && S.resolve(lr, nav()).pages.length) start(route, lr, k2); return; }
    if (c.hasAttribute('data-pv-back')) { var k3 = a('data-pv-back'); if (rule(k3)) start(route, S.withPage(rule(k3), route), k3); return; }
    if (c.hasAttribute('data-pv-off')) {
      var k4 = a('data-pv-off'), r4 = PUBS[k4]; if (!r4 || !window.confirm(t('pvOffConfirm', { title: r4.title || '' }))) return;
      PANEL = { route: route, mode: 'busy' }; drawPanel();
      Promise.resolve(STORE.remove(k4, r4.token, r4.parts || 1)).then(function () { delete PUBS[k4]; PANEL = { route: route, mode: 'idle', msg: t('pvGone') }; drawPanel(); }, function (err) { fail(route, err); });
    }
  });
  H.onRender(drawPanel);
  /* the store, once the hub is in: config public.store names it (default HubAnswers) */
  H.ready(function () {
    var g = window[P.store || 'HubAnswers']; if (!g) return;
    Promise.resolve(g.ready).then(function () {
      var s = typeof g.publicPages === 'function' ? g.publicPages() : g;
      if (!s || typeof s.subscribe !== 'function' || typeof s.put !== 'function') return;
      STORE = s;
      s.subscribe(function (o) { PUBS = o || {}; if (!BUSY) drawPanel(); });
      drawPanel();
    }, function () {});
  });

  window.HubPublic = { capture: capture, compose: function (rule, copies) { return compose(S.normalize(rule), copies); }, busy: function () { return BUSY; }, keyFor: S.keyFor, pace: PACE };
})(typeof window !== 'undefined' ? window : globalThis);
