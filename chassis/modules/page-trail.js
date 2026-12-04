/* M18 page trail: back and forward for the main column, beside the breadcrumb. The pages visited in this browser tab, in order,
 * so a person can go back after a link, a search or an assistant moved them. Each arrow is named after the page it goes to
 * ("Back to: Campaigns"), with the chassis's own backTo and forwardTo labels. A drawer opening or closing is not a step; a page,
 * a main tab or another view of a page is. Kept for the visit in sessionStorage under the hub's prefix, <prefix>:pg-trail, at
 * most 100 steps. After a step the arrow keeps the focus. A walk over many screens (Hub.quiet) neither records nor draws it.
 * Hub.pageTrail.amend() takes an address changed in place with no draw (the search page's words) into the current step.
 * The arrows carry data-pick-pass: an overlay that captures clicks over the hub, such as a pick mode that selects what was
 * clicked, lets a click inside [data-pick-pass] keep its own action (Hub.pickPass is the selector). */
(function () {
  var H = Hub, esc = H.esc, MAX = 100;
  H.labelDefaults({ pageTrail: 'Pages visited' });
  var area = function () { try { return sessionStorage; } catch (x) { return null; } };
  var T = { list: [], at: -1 }, stepping = null, focusDir = null;
  try { var saved = JSON.parse(H.store.get('pg-trail', area()) || 'null'); if (saved && Array.isArray(saved.list)) { T.list = saved.list.slice(-MAX); T.at = Math.min(saved.at, T.list.length - 1); } } catch (x) {}
  function key() { var q = Object.assign({}, H.state.query); delete q.d; delete q.dt; return H.hashFor(H.state.path, q).slice(1); }
  function title(k) { var path = k.split('?')[0]; return (H.titles || {})[path] || (H.navFind(path) || {}).label || path; }
  function save() { H.store.set('pg-trail', JSON.stringify({ list: T.list, at: T.at }), area()); }
  function record() {
    var k = key(); if (!H.state.path) return;
    if (stepping != null && T.list[stepping] === k) T.at = stepping;
    else if (T.list[T.at] !== k) { T.list = T.list.slice(0, T.at + 1).concat([k]).slice(-MAX); T.at = T.list.length - 1; }
    stepping = null; save();
  }
  function arrows() {
    if (H.quiet()) return;
    record();
    var m = document.getElementById('app-main'); if (!m) return;
    var old = m.querySelector('.pg-arrows'); if (old) old.remove();
    var b = function (dir, to, sym, label, plain) {
      var name = to ? H.t(label, { title: title(to) }) : H.t(plain);
      return '<button type="button" class="drawer-arrow" data-pg-step="' + dir + '" aria-label="' + esc(name) + '" title="' + esc(name) + '"' + (to ? '' : ' disabled') + '>' + sym + '</button>';
    };
    var html = '<span class="pg-arrows" role="group" aria-label="' + esc(H.t('pageTrail')) + '" data-pick-pass>' + b(-1, T.list[T.at - 1], '&larr;', 'backTo', 'drawerBack') + b(1, T.list[T.at + 1], '&rarr;', 'forwardTo', 'drawerForward') + '</span>';
    var cr = m.querySelector(':scope > .crumbs');
    if (cr) cr.insertAdjacentHTML('afterbegin', html);
    else m.insertAdjacentHTML('afterbegin', '<nav class="crumbs pg-only" aria-label="' + esc(H.t('breadcrumb')) + '">' + html + '</nav>');
    if (focusDir) {
      var dir = focusDir; focusDir = null;
      /* after the chassis has put focus on main */
      setTimeout(function () { var a = m.querySelector('[data-pg-step="' + dir + '"]:not([disabled])') || m.querySelector('[data-pg-step]:not([disabled])'); if (a) a.focus({ preventScroll: true }); }, 0);
    }
  }
  H.onRender(arrows);
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-pg-step]'); if (!btn || btn.disabled) return;
    var to = T.at + (+btn.getAttribute('data-pg-step')); if (to < 0 || to >= T.list.length) return;
    e.preventDefault(); focusDir = btn.getAttribute('data-pg-step'); stepping = to;
    if (T.list[to] === key()) { T.at = to; stepping = null; save(); H.render(); return; }
    location.hash = '#' + T.list[to];
  });
  H.pickPass = '[data-pick-pass]';
  H.pageTrail = function () { return { list: T.list.slice(), at: T.at }; };
  /* a module that changes the address of the page in place, with no draw (the search page's words), calls this so the step for
   * this page holds the address as it is now, and a step back to it opens it as it was left */
  H.pageTrail.amend = function () {
    if (H.quiet() || !H.state.path || T.at < 0) return;
    var k = key(), cur = T.list[T.at];
    if (cur && cur !== k && cur.split('?')[0] === k.split('?')[0]) { T.list[T.at] = k; save(); }
  };
})();
