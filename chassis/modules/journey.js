/* M17 journey map: a swimlane map on the diagram canvas (M10, list canvas before journey in modules). Lanes are bands by stage,
 * each step sits in its lane at a column set in the data, and the arrows run orthogonally, with rounded corners, in the margins
 * between lanes and the gaps between columns, so none passes under a step. Arrows that share a gap or a lane boundary each get a
 * track of their own, packed closer when there are many, so they stay inside it. Pointing at a step, or opening its drawer, lights its arrows, their labels and its neighbours.
 * Below the map the same steps as a list by lane; on a phone only the list shows.
 *   Hub.kit.lanes(data, { id?, drawer? }) -> { w, h, svg }   the layout and the router alone, for Hub.kit.canvas(id, { w, h, svg })
 *   Hub.kinds.journey(route, opts?)                          the page kind: HUB_DATA.journeyMap (opts.data), drawer jstep:<id>
 * Data: { title, lede, cols?, lanes: [{ id, label, what? }], statuses?: [{ id, label, tone?, dash? }],
 *         steps: [{ id, lane, col, title, what?, status?, owners?: [ids], links?: [{ label, href } or { label, ref }], source? }],
 *         edges: [{ from, to, label?, status? }] }
 * A step's col is set by hand (0 up to cols - 1, one step per lane and column). An arrow is dashed when its own status or a step
 * at either end has a status marked dash (not running yet). Owners name people of the people kind (M16) when it is mounted.
 * Hub.kinds.problems() reports unknown lanes, steps and statuses, a col out of range, two steps in one cell, an arrow to itself,
 * an arrow listed twice and a link whose scheme is dropped (only http(s), mailto and an image's data: are kept). */
(function () {
  var H = Hub, esc = H.esc, P = H.parts, t = H.t;
  H.labelDefaults({ lgMap: 'Map', lgList: 'Every step, by lane', lgHint: 'Point at a step to light its arrows; click it for its details.', lgDashed: 'Dashed: not running yet',
    lgStep: 'Step', lgLinks: 'Links', lgLane: 'Lane', lgStatus: 'Status', lgOwners: 'With', lgFrom: 'Comes from', lgTo: 'Leads to', lgSource: 'Source', lgCount: '{steps} steps in {lanes} lanes.' });
  var K = H.kinds = H.kinds || { list: [], checks: {} };
  K.mount = K.mount || function (kind, route, opts, drawer) { var m = { kind: kind, route: route, data: (opts && opts.data) || kind, drawer: (opts && opts.drawer) || drawer, opts: opts || {} }; K.list.push(m); return m; };
  K.mounted = K.mounted || function () { return K.list.map(function (m) { return { kind: m.kind, route: m.route, data: m.data, drawer: m.drawer }; }); };
  K.problems = K.problems || function () { var out = []; K.list.forEach(function (m) { var d = (window.HUB_DATA || {})[m.data]; if (d == null) out.push(m.kind + ' at ' + m.route + ': HUB_DATA.' + m.data + ' is missing'); else (K.checks[m.kind] ? K.checks[m.kind](d, m) : []).forEach(function (p) { out.push(m.kind + ' (HUB_DATA.' + m.data + '): ' + p); }); }); return out; };

  var list = function (x) { return Array.isArray(x) ? x : []; };
  var byId = function (arr, id) { return list(arr).filter(function (x) { return x && x.id === id; })[0] || null; };
  var colsOf = function (D) { return D.cols || list(D.steps).reduce(function (n, s) { return Math.max(n, (+s.col || 0) + 1); }, 1); };
  var dashed = function (D, id) { var s = byId(D.statuses, id); return !!(s && s.dash); };
  /* a link out of a page, as the page kinds (M16) check it: control characters go first, as the browser drops them too */
  var safe = K.safeHref || function (u) {
    var s = String(u == null ? '' : u).replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^(https?:|mailto:|data:image\/)/i.test(s)) return '';
    return s;
  };

  /* ─── layout: lanes top to bottom, columns left to right, a label strip on the left ─── */
  var L = { lab: 140, colW: 214, boxW: 184, boxH: 68, laneH: 112, pad: 14, r: 7 };
  /* an orthogonal path through points, corners rounded */
  function orth(pts) {
    var p = pts.filter(function (q, i) { return !i || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1]; }), d = 'M' + p[0][0] + ',' + p[0][1];
    for (var i = 1; i < p.length - 1; i++) {
      var a = p[i - 1], c = p[i], b = p[i + 1], la = Math.hypot(c[0] - a[0], c[1] - a[1]), lb = Math.hypot(b[0] - c[0], b[1] - c[1]);
      if (!la || !lb) continue;
      var r = Math.min(L.r, la / 2, lb / 2), s = [c[0] - (c[0] - a[0]) / la * r, c[1] - (c[1] - a[1]) / la * r], e = [c[0] + (b[0] - c[0]) / lb * r, c[1] + (b[1] - c[1]) / lb * r];
      d += ' L' + s[0] + ',' + s[1] + ' Q' + c[0] + ',' + c[1] + ' ' + e[0] + ',' + e[1];
    }
    return d + ' L' + p[p.length - 1][0] + ',' + p[p.length - 1][1];
  }
  function layout(D) {
    var lanes = {}, nodes = {}, cols = colsOf(D), gapUse = {}, track = {};
    list(D.lanes).forEach(function (l, i) { lanes[l.id] = i; });
    list(D.steps).forEach(function (s) {
      var li = lanes[s.lane]; if (li == null) return;
      nodes[s.id] = { s: s, li: li, x: L.lab + (+s.col || 0) * L.colW + (L.colW - L.boxW) / 2, y: li * L.laneH + (L.laneH - L.boxH) / 2, ports: { top: [], bottom: [], left: [], right: [] } };
    });
    var cx = function (n) { return n.x + L.boxW / 2; };
    /* the nth of count tracks around a line: 0, -1, +1, -2, +2 … steps of up to step px, packed closer so the outermost stays
     * within room px of the line, inside the margin no step reaches */
    function off(n, count, step, room) { var far = Math.floor(count / 2), sp = far ? Math.min(step, room / far) : step; return (n % 2 ? 1 : -1) * Math.floor(n / 2) * sp; }
    var GAP_ROOM = (L.colW - L.boxW) / 2 - 3, RUN_ROOM = (L.laneH - L.boxH) / 2 - 3;
    /* the gap between columns nearest both ends (gap k is left of column k); the arrow's track in it is set once all are counted */
    function gap(o) {
      var best = 0, bd = Infinity;
      for (var k = 0; k <= cols; k++) { var gx = L.lab + k * L.colW, dd = Math.abs(gx - cx(o.a)) + Math.abs(gx - cx(o.b)); if (dd < bd) { bd = dd; best = k; } }
      o.gk = best; o.gn = gapUse[best] = (gapUse[best] || 0) + 1;
    }
    /* a horizontal run on a lane boundary, each arrow on its own track: claim() counts, runY() places */
    var claimed = {};
    function claim(b) { track[b] = (track[b] || 0) + 1; }
    function runY(b) { var n = claimed[b] = (claimed[b] || 0) + 1; return b + off(n, track[b] || n, 5, RUN_ROOM); }
    var E = [];
    list(D.edges).forEach(function (e, i) {
      var a = nodes[e.from], b = nodes[e.to]; if (!a || !b || a === b) return;
      var dl = b.li - a.li, o = { e: e, i: i, a: a, b: b };
      if (!dl) {
        if (Math.abs((+b.s.col) - (+a.s.col)) === 1) { o.kind = 'side'; o.sa = b.x > a.x ? 'right' : 'left'; o.sb = b.x > a.x ? 'left' : 'right'; }
        else { o.kind = 'under'; o.sa = 'bottom'; o.sb = 'bottom'; }
      } else if (Math.abs(dl) === 1) { o.kind = 'next'; o.sa = dl > 0 ? 'bottom' : 'top'; o.sb = dl > 0 ? 'top' : 'bottom'; }
      else { o.kind = 'route'; o.sa = dl > 0 ? 'bottom' : 'top'; o.sb = dl > 0 ? 'top' : 'bottom'; gap(o); }
      /* the lane boundaries the arrow runs along */
      var down = b.li > a.li;
      o.runs = o.kind === 'under' ? [(a.li + 1) * L.laneH] : o.kind === 'next' ? [(a.li + (down ? 1 : 0)) * L.laneH] : o.kind === 'route' ? [(a.li + (down ? 1 : 0)) * L.laneH, (b.li + (down ? 0 : 1)) * L.laneH] : [];
      o.runs.forEach(claim);
      a.ports[o.sa].push({ o: o, end: 'a' }); b.ports[o.sb].push({ o: o, end: 'b' });
      E.push(o);
    });
    E.forEach(function (o) { if (o.kind === 'route') o.gx = L.lab + o.gk * L.colW + off(o.gn, gapUse[o.gk], 6, GAP_ROOM); });
    /* a port's sort key: where its arrow heads, so the ends along a side do not cross */
    var aim = function (p) { return p.o.kind === 'route' ? p.o.gx : cx(p.end === 'a' ? p.o.b : p.o.a); };
    /* spread the ends along each side, in the order the arrows leave */
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id];
      ['top', 'bottom'].forEach(function (side) {
        var ps = n.ports[side].sort(function (p, q) { return aim(p) - aim(q); }), m = ps.length;
        ps.forEach(function (p, j) { p.o[p.end === 'a' ? 'pa' : 'pb'] = { x: n.x + L.boxW * (j + 1) / (m + 1), y: side === 'top' ? n.y : n.y + L.boxH }; });
      });
      ['left', 'right'].forEach(function (side) {
        var ps = n.ports[side], m = ps.length;
        ps.forEach(function (p, j) { p.o[p.end === 'a' ? 'pa' : 'pb'] = { x: side === 'left' ? n.x : n.x + L.boxW, y: n.y + L.boxH * (j + 1) / (m + 1) }; });
      });
    });
    E.forEach(function (o) {
      var A = o.pa, B = o.pb;
      /* neighbours in a lane: straight across, with a step at the middle of the gap when the ends sit at different heights */
      if (o.kind === 'side') { var mx = (A.x + B.x) / 2; o.d = A.y === B.y ? 'M' + A.x + ',' + A.y + ' L' + B.x + ',' + B.y : orth([[A.x, A.y], [mx, A.y], [mx, B.y], [B.x, B.y]]); o.lx = mx; o.ly = o.a.y - 6; }
      /* the next lane, or back along a lane: out, along the boundary, in */
      else if (o.kind === 'under' || o.kind === 'next') { var y = runY(o.runs[0]); o.d = orth([[A.x, A.y], [A.x, y], [B.x, y], [B.x, B.y]]); }
      else {
        var ya = runY(o.runs[0]), yb = runY(o.runs[1]);
        o.d = orth([[A.x, A.y], [A.x, ya], [o.gx, ya], [o.gx, yb], [B.x, yb], [B.x, B.y]]);
      }
    });
    return { w: L.lab + cols * L.colW + L.pad, h: list(D.lanes).length * L.laneH, nodes: nodes, edges: E };
  }
  /* text in at most max lines of about n characters; the last is cut with an ellipsis */
  function wrap(s, n, max) {
    var lines = [''];
    String(s || '').split(/\s+/).filter(Boolean).forEach(function (w) { var c = lines[lines.length - 1]; if (c && (c + ' ' + w).length > n) lines.push(w); else lines[lines.length - 1] = c ? c + ' ' + w : w; });
    if (lines.length > max) { lines = lines.slice(0, max - 1).concat([lines.slice(max - 1).join(' ')]); }
    if (lines[max - 1] && lines[max - 1].length > n) lines[max - 1] = lines[max - 1].slice(0, n - 1) + '…';
    return lines.filter(Boolean);
  }
  /* where an arrow's label sits: by the end away from the lit step */
  var labelAt = function (p, side) { return side === 'top' ? [p.x, p.y - 7, 'middle'] : side === 'bottom' ? [p.x, p.y + 15, 'middle'] : side === 'left' ? [p.x - 5, p.y - 5, 'end'] : [p.x + 5, p.y - 5, 'start']; };
  var ownerName = function (id) { var p = K.person ? K.person(id) : null; return p ? p.name : id; };
  var statusOf = function (D, id) { return byId(D.statuses, id); };
  function lanes(D, o) {
    o = o || {};
    var G = layout(D), id = String(o.id || 'lg').replace(/[^a-z0-9_-]/gi, ''), dr = o.drawer || 'jstep';
    var h = '<defs><marker id="' + id + '-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="lg-ah"/></marker>' +
      '<marker id="' + id + '-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="lg-ah-on"/></marker></defs>';
    list(D.lanes).forEach(function (l, i) {
      var y = i * L.laneH;
      h += '<g class="lg-lane' + (i % 2 ? ' lg-odd' : '') + '"><rect x="0" y="' + y + '" width="' + G.w + '" height="' + L.laneH + '"/><text x="12" y="' + (y + 24) + '" class="lg-lt">' + esc(l.label) + '</text>' +
        wrap(l.what, 20, 4).map(function (s, k) { return '<text x="12" y="' + (y + 42 + k * 14) + '" class="lg-lw">' + esc(s) + '</text>'; }).join('') + '</g>';
    });
    G.edges.forEach(function (e) {
      var dash = dashed(D, e.e.status) || dashed(D, e.a.s.status) || dashed(D, e.b.s.status);
      h += '<g class="lg-e' + (dash ? ' lg-dash' : '') + '" data-from="' + esc(e.e.from) + '" data-to="' + esc(e.e.to) + '"><path class="lg-p" d="' + e.d + '" marker-end="url(#' + id + '-a)" data-on-marker="url(#' + id + '-ah)"/><title>' + esc(e.a.s.title + ' → ' + e.b.s.title + (e.e.label ? ': ' + e.e.label : '')) + '</title></g>';
    });
    Object.keys(G.nodes).forEach(function (k) {
      var n = G.nodes[k], s = n.s, st = statusOf(D, s.status), who = list(s.owners).map(ownerName).join(', ');
      h += '<g class="lg-n' + (st && st.dash ? ' lg-dash' : '') + '" data-tone="' + esc((st && st.tone) || '') + '" data-step="' + esc(s.id) + '"' + P.ref(dr, s.id) + ' role="button" aria-label="' + esc(s.title + (st ? ', ' + st.label : '')) + '">' +
        '<rect x="' + n.x + '" y="' + n.y + '" width="' + L.boxW + '" height="' + L.boxH + '" rx="8"/>' +
        wrap(s.title, 25, 2).map(function (ln, j) { return '<text x="' + (n.x + 10) + '" y="' + (n.y + 20 + j * 16) + '" class="lg-nt">' + esc(ln) + '</text>'; }).join('') +
        '<text x="' + (n.x + 10) + '" y="' + (n.y + L.boxH - 10) + '" class="lg-ns">' + esc(wrap([st ? st.label : '', who].filter(Boolean).join(' · '), 30, 1)[0] || '') + '</text></g>';
    });
    /* the labels last, over everything; they show while their arrow is lit */
    G.edges.forEach(function (e) {
      if (!e.e.label) return;
      [[e.pb, e.sb, e.e.from], [e.pa, e.sa, e.e.to]].forEach(function (x) {
        var at = e.kind === 'side' ? [e.lx, e.ly, 'middle'] : labelAt(x[0], x[1]);
        h += '<text class="lg-el" data-lit="' + esc(x[2]) + '" x="' + at[0] + '" y="' + at[1] + '" text-anchor="' + at[2] + '">' + esc(e.e.label) + '</text>';
      });
    });
    return { w: G.w, h: G.h, svg: h };
  }

  /* ─── lighting a step's arrows: on pointing or focus, else the step whose drawer is open ─── */
  var open = {}, hover = null;
  function light(svg, id) {
    if (!svg) return;
    var near = {}; svg.classList.toggle('lg-hi', !!id);
    svg.querySelectorAll('.lg-e').forEach(function (e) {
      var on = !!id && (e.getAttribute('data-from') === id || e.getAttribute('data-to') === id), p = e.querySelector('.lg-p');
      e.classList.toggle('on', on);
      if (p) { if (!p.hasAttribute('data-off-marker')) p.setAttribute('data-off-marker', p.getAttribute('marker-end') || ''); p.setAttribute('marker-end', on ? p.getAttribute('data-on-marker') : p.getAttribute('data-off-marker')); }
      if (on) { near[e.getAttribute('data-from')] = 1; near[e.getAttribute('data-to')] = 1; }
    });
    svg.querySelectorAll('.lg-el').forEach(function (e) { e.classList.toggle('on', !!id && e.getAttribute('data-lit') === id); });
    svg.querySelectorAll('.lg-n').forEach(function (n) { n.classList.toggle('near', !!id && !!near[n.getAttribute('data-step')]); });
  }
  var svgOf = function (el) { return el && el.closest && el.closest('.lg-map svg.cv-svg'); };
  var lit = function (svg) { var m = svg && svg.closest('[data-lg]'); return m ? open[m.getAttribute('data-lg')] || null : null; };
  document.addEventListener('pointerover', function (e) {
    var svg = svgOf(e.target); if (!svg) { if (hover) { hover = null; document.querySelectorAll('.lg-map svg.cv-svg').forEach(function (s) { light(s, lit(s)); }); } return; }
    var n = e.target.closest('.lg-n'), id = n ? n.getAttribute('data-step') : null;
    if (id === hover) return; hover = id; light(svg, id || lit(svg));
  });
  document.addEventListener('focusin', function (e) { var n = e.target.closest && e.target.closest('.lg-map .lg-n'); if (n) { hover = n.getAttribute('data-step'); light(svgOf(n), hover); } });
  function relight() { document.querySelectorAll('.lg-map svg.cv-svg').forEach(function (s) { if (!hover) light(s, lit(s)); }); }

  /* ─── the page kind ─── */
  function journey(route, opts) {
    var m = K.mount('journey', route, opts, 'jstep'), key = (opts && opts.data) || 'journeyMap';
    m.data = key;
    var D = function () { return (window.HUB_DATA || {})[key] || null; };
    var chipOf = function (d, id) { var s = statusOf(d, id); return s ? '<span class="chip' + (s.tone ? ' ' + esc(s.tone) : '') + '">' + esc(s.label) + '</span>' : ''; };
    var mapId = 'lg-' + route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
    H.route(route, function () {
      var d = D() || { lanes: [], steps: [], edges: [] }, S = lanes(d, { id: mapId, drawer: m.drawer }), ttl = d.title || (H.navFind(route) || {}).label || '';
      var legend = list(d.statuses).map(function (s) { return '<span>' + chipOf(d, s.id) + ' <span class="kd-sub">' + list(d.steps).filter(function (x) { return x.status === s.id; }).length + '</span></span>'; }).join('') +
        (list(d.statuses).some(function (s) { return s.dash; }) ? '<span class="lg-dashkey"><svg width="34" height="10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5"/></svg> <span class="kd-sub">' + esc(t('lgDashed')) + '</span></span>' : '');
      var lanesList = list(d.lanes).map(function (l) {
        var steps = list(d.steps).filter(function (s) { return s.lane === l.id; }).sort(function (a, b) { return a.col - b.col; });
        return '<h3 class="lg-lh">' + esc(l.label) + (l.what ? ' <span class="kd-sub">' + esc(l.what) + '</span>' : '') + '</h3><ul class="lg-ul">' + steps.map(function (s) {
          return '<li class="lg-li"' + P.ref(m.drawer, s.id) + '><span><b>' + esc(s.title) + '</b> ' + chipOf(d, s.status) + '</span>' + (s.what ? '<span>' + esc(s.what) + '</span>' : '') + (list(s.owners).length ? '<span class="kd-sub">' + esc(list(s.owners).map(ownerName).join(', ')) + '</span>' : '') + '</li>';
        }).join('') + '</ul>';
      }).join('');
      return P.head(ttl, d.lede) + (legend ? '<div class="lg-legend">' + legend + '</div>' : '') +
        '<p class="kd-sub">' + esc(t('lgCount', { steps: list(d.steps).length, lanes: list(d.lanes).length })) + ' <span class="lg-hint">' + esc(t('lgHint')) + '</span></p>' +
        '<div class="lg-map" data-lg="' + esc(mapId) + '">' + H.kit.canvas(mapId, { w: S.w, h: S.h, svg: S.svg, title: t('lgMap') + ': ' + ttl }) + '</div>' +
        '<section class="lg-list"><h2>' + esc(t('lgList')) + '</h2>' + lanesList + '</section>';
    });
    H.onDrawer(function (ref) { open[mapId] = ref && ref.indexOf(m.drawer + ':') === 0 ? ref.slice(m.drawer.length + 1) : null; relight(); });
    H.onRender(relight);
    H.drawer(m.drawer, function (id) {
      var d = D() || {}, s = byId(d.steps, id); if (!s) return null;
      var ln = byId(d.lanes, s.lane), st = statusOf(d, s.status);
      var other = function (e, end) { var o = byId(d.steps, e[end]); return o ? '<li><button type="button" class="linkbtn" data-d="' + esc(m.drawer + ':' + o.id) + '">' + esc(o.title) + '</button>' + (e.label ? ' <span class="kd-sub">' + esc(e.label) + '</span>' : '') + '</li>' : ''; };
      var ins = list(d.edges).filter(function (e) { return e.to === id; }), outs = list(d.edges).filter(function (e) { return e.from === id; });
      var who = list(s.owners).map(function (o) { var p = K.person ? K.person(o) : null; return p ? '<button type="button" class="linkbtn" data-d="' + esc(p.ref) + '">' + esc(p.name) + '</button>' : esc(o); }).join(', ');
      var links = list(s.links).map(function (l) {
        if (l.ref) return '<li><button type="button" class="linkbtn" data-d="' + esc(l.ref) + '">' + esc(l.label || l.ref) + '</button></li>';
        var h = safe(l.href); if (!h) return '';
        return '<li><a href="' + esc(h) + '"' + (/^https?:/i.test(h) ? ' target="_blank" rel="noopener"' : '') + '>' + esc(l.label || h) + '</a></li>';
      }).join('');
      var step = (s.what ? '<p>' + esc(s.what) + '</p>' : '') + P.kv([[t('lgStatus'), chipOf(d, s.status)], [t('lgLane'), esc(ln ? ln.label : s.lane)], [t('lgOwners'), who]]) +
        (ins.length ? '<h3>' + esc(t('lgFrom')) + '</h3><ul class="kd-links">' + ins.map(function (e) { return other(e, 'from'); }).join('') + '</ul>' : '') +
        (outs.length ? '<h3>' + esc(t('lgTo')) + '</h3><ul class="kd-links">' + outs.map(function (e) { return other(e, 'to'); }).join('') + '</ul>' : '') +
        (s.source ? '<p class="kd-sub">' + esc(t('lgSource')) + ': ' + esc(s.source) + '</p>' : '');
      return { title: s.title, sub: esc([ln ? ln.label : s.lane, st ? st.label : ''].filter(Boolean).join(' · ')), tabs: [['step', t('lgStep'), step]].concat(links ? [['links', t('lgLinks'), '<ul class="kd-links">' + links + '</ul>']] : []) };
    });
    H.ready(function () { if (H.search && H.search.source) H.search.source(function () { var d = D(); return d ? list(d.steps).map(function (s) { var ln = byId(d.lanes, s.lane); return { title: s.title, text: [s.what, ln && ln.label, s.source], ref: m.drawer + ':' + s.id, route: route }; }) : []; }); });
    return m;
  }
  K.checks.journey = function (D) {
    var out = [], cols = colsOf(D), cell = {}, pairs = {};
    ['lanes', 'steps', 'edges'].forEach(function (k) { if (!Array.isArray(D[k])) out.push(k + ' is not a list'); });
    [['lanes', D.lanes], ['steps', D.steps], ['statuses', D.statuses]].forEach(function (x) { var seen = {}; list(x[1]).forEach(function (o, i) { if (!o || !o.id) out.push(x[0] + '[' + i + '] has no id'); else if (seen[o.id]) out.push(x[0] + ': id "' + o.id + '" is used twice'); else seen[o.id] = 1; }); });
    list(D.steps).forEach(function (s, i) {
      var at = 'steps[' + i + '] (' + s.id + ')';
      if (!byId(D.lanes, s.lane)) out.push(at + ': lane "' + s.lane + '" is no lane');
      if (!(Number.isInteger(s.col) && s.col >= 0 && s.col < cols)) out.push(at + ': col ' + s.col + ' is not a whole number from 0 to ' + (cols - 1));
      var c = s.lane + '|' + s.col; if (cell[c]) out.push(at + ': shares lane ' + s.lane + ', col ' + s.col + ' with ' + cell[c]); else cell[c] = s.id;
      if (s.status != null && list(D.statuses).length && !byId(D.statuses, s.status)) out.push(at + ': status "' + s.status + '" is not in statuses');
      if (!s.title) out.push(at + ' has no title');
      list(s.links).forEach(function (l) { if (l && !l.ref && l.href && !safe(l.href)) out.push(at + ': link "' + (l.label || '') + '" has a scheme that is not allowed'); });
    });
    list(D.edges).forEach(function (e, i) {
      var at = 'edges[' + i + '] (' + e.from + ' → ' + e.to + ')';
      if (!byId(D.steps, e.from) || !byId(D.steps, e.to)) out.push(at + ': names a step that is not there');
      if (e.from === e.to) out.push(at + ': an arrow to itself');
      var k = e.from + '>' + e.to; if (pairs[k]) out.push(at + ': listed twice'); pairs[k] = 1;
      if (e.status != null && list(D.statuses).length && !byId(D.statuses, e.status)) out.push(at + ': status "' + e.status + '" is not in statuses');
    });
    return out;
  };
  H.kit = H.kit || {}; H.kit.lanes = lanes;
  K.journey = journey;
})();
