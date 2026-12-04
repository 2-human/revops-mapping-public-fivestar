/* M16 page kinds: the reference pages several hubs wrote for themselves, as one call each. A view mounts a kind on a route; the
 * kind draws the page and its drawer from one key of HUB_DATA, which it reads anew on every draw (a live store may change it).
 *   Hub.kinds.glossary(route, opts?)   HUB_DATA.glossary: terms A to Z with group filters; drawer term:<id> with related terms
 *   Hub.kinds.brand(route, opts?)      HUB_DATA.brand: colours (RGB, approximate CMYK), contrast verdicts per named pair, type,
 *                                      topics (drawer brand:<id>) and downloads, from the brand's token source
 *   Hub.kinds.assets(route, opts?)     HUB_DATA.assets: a grid filtered by type; drawer asset:<id> with a preview, where it is used,
 *                                      Download and Open
 *   Hub.kinds.people(route, opts?)     HUB_DATA.people: who is who, and what each has open (from the tasks kind, by owner)
 *   Hub.kinds.tasks(route, opts?)      HUB_DATA.tasks: one table of work items with a status history; Hub.tasks.source() adds
 *                                      items kept elsewhere (a live store) to the same table
 *   opts: { data: key in HUB_DATA (default the kind's name), drawer: drawer type, owes(person) -> [{ title, ref?, status?, since? }] }
 * Hub.kinds.problems() lists what is wrong in the data of every kind mounted (unknown ids, a pair below the contrast it needs, a
 * history that disagrees with its status); validate-hub.mjs fails on them and the page warns in the console. Every word on the
 * page comes from the data (title, lede, names) or from labels. The kinds register search sources when the search module (M15)
 * is loaded, so their items are found with draw: false too. */
(function () {
  var H = Hub, esc = H.esc, P = H.parts, norm = H.norm, t = H.t;
  H.labelDefaults({
    kdAll: 'All', kdFilter: 'Show', kdEmpty: 'Nothing here yet.', kdOpenLink: 'Open', kdDownload: 'Download', kdPlanned: 'Planned', kdSource: 'Source',
    glMeaning: 'Meaning', glRelated: 'Related terms', glInHub: 'In this hub', glInGroup: 'All terms in {group}',
    brColours: 'Colours', brContrast: 'Contrast', brType: 'Type', brTopics: 'Guidelines', brDownloads: 'Downloads', brSample: 'Sample text',
    brPair: 'Pair', brRatio: 'Contrast', brVerdict: 'Use', brOn: '{fg} on {bg}', brNeeds: 'needs {need}',
    brAAA: 'AAA: any text', brAA: 'AA: any text', brLarge: 'Large text and graphics only', brNone: 'Not for text', brCmyk: 'CMYK about {v}',
    asType: 'Type', asFile: 'File', asSize: 'Size', asWhere: 'Where it is used', asNoPreview: 'No preview',
    pePerson: 'Name', peOrg: 'Organisation', peRole: 'Role', peOpen: 'Open', peOpenWith: 'Open with them', peNone: 'Nothing open.',
    tsTask: 'Task', tsStatus: 'Status', tsWith: 'With', tsStream: 'Stream', tsUpdated: 'Updated', tsAdded: 'Added', tsFrom: 'From',
    tsHistory: 'History', tsSetStatus: 'Set the status', tsOpenItems: 'Not done', tsNoHistory: 'No history yet.',
    tsOpen: 'Open', tsDoing: 'In progress', tsDecide: 'To decide', tsLater: 'Later', tsDone: 'Done'
  });

  /* ─── the registry, shared with the journey map (M17), which may load first ─── */
  var K = H.kinds = H.kinds || { list: [], checks: {} };
  K.mounted = function () { return K.list.map(function (m) { return { kind: m.kind, route: m.route, data: m.data, drawer: m.drawer }; }); };
  K.problems = function () {
    var out = [];
    K.list.forEach(function (m) {
      var d = (window.HUB_DATA || {})[m.data];
      if (d == null) { out.push(m.kind + ' at ' + m.route + ': HUB_DATA.' + m.data + ' is missing'); return; }
      (K.checks[m.kind] ? K.checks[m.kind](d, m) : []).forEach(function (p) { out.push(m.kind + ' (HUB_DATA.' + m.data + '): ' + p); });
    });
    return out;
  };
  K.mount = K.mount || function (kind, route, opts, drawer) {
    var m = { kind: kind, route: route, data: (opts && opts.data) || kind, drawer: (opts && opts.drawer) || drawer, opts: opts || {} };
    K.list.push(m); return m;
  };
  if (!K.warned) { K.warned = true; H.ready(function () { if (window.console && navigator.userAgent) K.problems().forEach(function (p) { console.warn('hub kinds: ' + p); }); }); }

  /* ─── shared parts ─── */
  var dataOf = function (m) { return (window.HUB_DATA || {})[m.data] || null; };
  var list = function (x) { return Array.isArray(x) ? x : []; };
  var byId = function (arr, id) { return list(arr).filter(function (x) { return x && x.id === id; })[0] || null; };
  var title = function (m, d) { return (d && d.title) || (H.titles || {})[m.route] || (H.navFind(m.route) || {}).label || ''; };
  var head = function (m, d) { return P.head(title(m, d), d && d.lede); };
  var chip = function (text, tone) { return '<span class="chip' + (tone ? ' ' + esc(tone) : '') + '">' + esc(text) + '</span>'; };
  var empty = function () { return '<p class="empty">' + esc(t('kdEmpty')) + '</p>'; };
  /* a link out of a page: a scheme other than http(s), mailto or an image's data: is dropped. Control characters go first, as the
   * browser's URL parser drops them too, so "java\tscript:" or "\u0001javascript:" is seen as the scheme it is */
  K.safeHref = function (u) {
    var s = String(u == null ? '' : u).replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^(https?:|mailto:|data:image\/)/i.test(s)) return '';
    return s;
  };
  var safe = function (u) { return K.safeHref(u); };
  /* links in the data whose scheme is dropped, for the checks */
  var badLinks = function (arr, at) { return list(arr).filter(function (l) { return l && !l.ref && l.href && !safe(l.href); }).map(function (l) { return at + ': link "' + (l.label || '') + '" has a scheme that is not allowed'; }); };
  /* a link inside the hub or out of it: { label, ref } opens that drawer over this page; { label, href } goes there */
  function link(l) {
    if (!l) return '';
    if (typeof l === 'string') l = { label: l, href: l };
    if (l.ref) return '<button type="button" class="linkbtn" data-d="' + esc(l.ref) + '">' + esc(l.label || l.ref) + '</button>';
    var h = safe(l.href); if (!h) return esc(l.label || '');
    var out = /^https?:/i.test(h);
    return '<a href="' + esc(h) + '"' + (out ? ' target="_blank" rel="noopener"' : '') + '>' + esc(l.label || h) + '</a>';
  }
  /* filter links: a query key on the page's own address, so a filter can be sent */
  function pills(m, key, cur, items, total) {
    var a = function (id, label, n) {
      var q = {}; if (id) q[key] = id;
      return '<a href="' + esc(H.hashFor(m.route, q)) + '"' + ((id || null) === (cur || null) ? ' aria-current="page"' : '') + '>' + esc(label) + (n != null ? ' <span class="cnt">' + esc(n) + '</span>' : '') + '</a>';
    };
    return '<nav class="kd-pills" aria-label="' + esc(t('kdFilter')) + '">' + a(null, t('kdAll'), total) + items.map(function (x) { return a(x.id, x.label, x.n); }).join('') + '</nav>';
  }
  var idsOf = function (arr) { return list(arr).map(function (x) { return x && x.id; }); };
  function dupes(arr, what) { var seen = {}, out = []; idsOf(arr).forEach(function (id, i) { if (id == null || id === '') out.push(what + '[' + i + '] has no id'); else if (seen[id]) out.push(what + ': id "' + id + '" is used twice'); seen[id] = 1; }); return out; }
  var day = function (s) { return s ? H.fmt.day(s) : ''; };
  var dateOk = function (s) { return s == null || s === '' || !isNaN(new Date(String(s).length === 10 ? s + 'T12:00:00' : s)); };
  /* search entries for a kind's items, when the search module is loaded */
  function searchable(m, fn) { H.ready(function () { if (H.search && H.search.source) H.search.source(function () { var d = dataOf(m); return d ? fn(d) : []; }); }); }

  /* ─── glossary ─── */
  function glossary(route, opts) {
    var m = K.mount('glossary', route, opts, 'term');
    var groupsOf = function (d) { return list(d.groups).map(function (g) { return typeof g === 'string' ? { id: g, label: g } : g; }); };
    var groupLabel = function (d, id) { var g = byId(groupsOf(d), id); return g ? g.label : id; };
    var letter = function (x) { var c = norm(x.term).charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : '#'; };
    var sorted = function (d) { return list(d.terms).slice().sort(function (a, b) { return norm(a.term).localeCompare(norm(b.term)); }); };
    H.route(route, function (rest, q) {
      var d = dataOf(m) || {}, groups = groupsOf(d), cur = byId(groups, q.g) ? q.g : null, terms = sorted(d).filter(function (x) { return !cur || x.group === cur; }), letters = [];
      terms.forEach(function (x) { var l = letter(x); if (letters.indexOf(l) < 0) letters.push(l); });
      var counts = groups.map(function (g) { return { id: g.id, label: g.label, n: list(d.terms).filter(function (x) { return x.group === g.id; }).length }; });
      return head(m, d) + (groups.length ? pills(m, 'g', cur, counts, list(d.terms).length) : '') + (!terms.length ? empty() : letters.map(function (l) {
        return '<section class="gl-sec"><h2 class="gl-letter">' + esc(l) + '</h2><ul class="gl-list">' + terms.filter(function (x) { return letter(x) === l; }).map(function (x) {
          return '<li class="gl-row"' + P.ref(m.drawer, x.id) + '><b class="gl-term">' + esc(x.term) + '</b>' + (x.group ? ' ' + chip(groupLabel(d, x.group)) : '') + '<span class="gl-def">' + esc(x.meaning) + '</span></li>';
        }).join('') + '</ul></section>';
      }).join(''));
    });
    H.drawer(m.drawer, function (id) {
      var d = dataOf(m) || {}, x = byId(d.terms, id); if (!x) return null;
      var rel = list(x.see).map(function (s) { return byId(d.terms, s); }).filter(Boolean);
      var links = list(x.links).map(function (l) { return '<li>' + link(l) + '</li>'; });
      if (x.group) links.push('<li><a href="' + esc(H.hashFor(m.route, { g: x.group })) + '">' + esc(t('glInGroup', { group: groupLabel(d, x.group) })) + '</a></li>');
      return { title: x.term, sub: x.group ? chip(groupLabel(d, x.group)) : '', tabs: [['meaning', t('glMeaning'),
        '<p class="gl-mean">' + esc(x.meaning) + '</p>' +
        (rel.length ? '<h3>' + esc(t('glRelated')) + '</h3><ul class="kd-links">' + rel.map(function (r) { return '<li><button type="button" class="linkbtn" data-d="' + esc(m.drawer + ':' + r.id) + '">' + esc(r.term) + '</button></li>'; }).join('') + '</ul>' : '') +
        (links.length ? '<h3>' + esc(t('glInHub')) + '</h3><ul class="kd-links">' + links.join('') + '</ul>' : '')]] };
    });
    searchable(m, function (d) { return list(d.terms).map(function (x) { return { title: x.term, text: [x.meaning], ref: m.drawer + ':' + x.id, route: m.route }; }); });
    return m;
  }
  K.checks.glossary = function (d) {
    var out = dupes(d.terms, 'terms'), groups = list(d.groups).map(function (g) { return typeof g === 'string' ? g : g && g.id; });
    if (!Array.isArray(d.terms)) out.push('terms is not a list');
    list(d.terms).forEach(function (x, i) {
      if (!x.term) out.push('terms[' + i + '] has no term');
      if (x.group && groups.length && groups.indexOf(x.group) < 0) out.push('terms[' + i + '] (' + x.id + '): group "' + x.group + '" is not in groups');
      list(x.see).forEach(function (s) { if (!byId(d.terms, s)) out.push('terms[' + i + '] (' + x.id + '): see names "' + s + '", which is no term'); else if (s === x.id) out.push('terms[' + i + '] (' + x.id + '): sees itself'); });
      out = out.concat(badLinks(list(x.links).map(function (l) { return typeof l === 'string' ? { href: l } : l; }), 'terms[' + i + '] (' + x.id + ')'));
    });
    return out;
  };

  /* ─── brand book: colours, contrast verdicts, type, topics, downloads ─── */
  var HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  function rgb(h) { var s = String(h).slice(1); if (s.length === 3) s = s.replace(/./g, '$&$&'); return [0, 2, 4].map(function (i) { return parseInt(s.slice(i, i + 2), 16); }); }
  function lum(h) { var c = rgb(h).map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  /* WCAG 2 contrast. The verdict is on the exact ratio, and the ratio is shown cut, never rounded up, so 4.499 never reads 4.50 */
  var RANK = { none: 0, large: 1, AA: 2, AAA: 3 };
  function contrast(a, b) {
    if (!HEX.test(a) || !HEX.test(b)) return null;
    var x = lum(a), y = lum(b), r = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    return { ratio: r, shown: (Math.floor(r * 100) / 100).toFixed(2) + ':1', verdict: r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'large' : 'none' };
  }
  /* an approximate CMYK from RGB, for a printer to match on paper, never a print profile */
  function cmyk(h) { var c = rgb(h).map(function (v) { return v / 255; }), k = 1 - Math.max(c[0], c[1], c[2]); return k >= 1 ? [0, 0, 0, 100] : c.map(function (v) { return Math.round((1 - v - k) / (1 - k) * 100); }).concat(Math.round(k * 100)); }
  var VERDICT = { AAA: ['brAAA', 'ok'], AA: ['brAA', 'ok'], large: ['brLarge', 'warn'], none: ['brNone', 'bad'] };
  var font = function (s) { return String(s || '').replace(/[;{}<>"\\]/g, ''); };
  function brand(route, opts) {
    var m = K.mount('brand', route, opts, 'brand');
    H.route(route, function () {
      var d = dataOf(m) || {}, C = list(d.colors), name = function (id) { var c = byId(C, id); return c ? c.name : id; }, hex = function (id) { var c = byId(C, id); return c && c.hex; };
      var sw = C.filter(function (c) { return HEX.test(c.hex); }).map(function (c) {
        var v = rgb(c.hex), k = cmyk(c.hex);
        return '<figure class="br-sw"><div class="br-chip" style="background:' + esc(c.hex) + '"></div><figcaption><b>' + esc(c.name) + '</b><code>' + esc(c.hex.toUpperCase()) + '</code><code>RGB ' + v.join(' ') + '</code><code>' + esc(t('brCmyk', { v: k.join(' ') })) + '</code>' + (c.role ? '<span>' + esc(c.role) + '</span>' : '') + '</figcaption></figure>';
      }).join('');
      var pairs = list(d.pairs).map(function (p) {
        var r = contrast(hex(p.fg), hex(p.bg)); if (!r) return '';
        var v = VERDICT[r.verdict], short = p.need && RANK[p.need] != null && RANK[r.verdict] < RANK[p.need];
        return '<tr><td><span class="br-pair" style="background:' + esc(hex(p.bg)) + ';color:' + esc(hex(p.fg)) + '">' + esc(p.sample || d.sample || t('brSample')) + '</span></td><td>' + esc(t('brOn', { fg: name(p.fg), bg: name(p.bg) })) + (p.use ? '<br><span class="kd-sub">' + esc(p.use) + '</span>' : '') + '</td>' +
          '<td class="num">' + esc(r.shown) + '</td><td>' + chip(t(v[0]), v[1]) + (short ? ' ' + chip(t('brNeeds', { need: p.need === 'large' ? t('brLarge') : p.need }), 'bad') : '') + '</td></tr>';
      });
      var type = list(d.type).map(function (x) { return '<div class="br-type"><div class="br-type-s" style="font-family:' + esc(font(x.family)) + '">' + esc(x.sample || x.name) + '</div><div><b>' + esc(x.name) + '</b> <code>' + esc(x.family) + '</code>' + (x.use ? '<br><span class="kd-sub">' + esc(x.use) + '</span>' : '') + '</div></div>'; }).join('');
      var topics = list(d.topics).map(function (x) { return '<div class="tile br-topic"' + P.ref(m.drawer, x.id) + '><div class="k">' + esc(x.title) + '</div>' + (x.summary ? '<div class="s">' + esc(x.summary) + '</div>' : '') + '</div>'; }).join('');
      var dl = list(d.downloads).map(function (x) {
        var h = safe(x.href);
        return '<li>' + (x.status === 'planned' || !h ? esc(x.label) + ' ' + chip(t('kdPlanned')) : '<a href="' + esc(h) + '" download>' + esc(x.label) + '</a>') + (x.kind ? ' <span class="kd-sub">' + esc(x.kind) + '</span>' : '') + '</li>';
      }).join('');
      return head(m, d) +
        (sw ? '<h2>' + esc(t('brColours')) + '</h2><div class="br-sws">' + sw + '</div>' : '') +
        (pairs.join('') ? '<h2>' + esc(t('brContrast')) + '</h2>' + P.table([t('brSample'), t('brPair'), t('brRatio'), t('brVerdict')], pairs.filter(Boolean), [2], { stack: true }) : '') +
        (type ? '<h2>' + esc(t('brType')) + '</h2>' + type : '') +
        (topics ? '<h2>' + esc(t('brTopics')) + '</h2><div class="tiles">' + topics + '</div>' : '') +
        (dl ? '<h2>' + esc(t('brDownloads')) + '</h2><ul class="kd-links">' + dl + '</ul>' : '');
    });
    H.drawer(m.drawer, function (id) {
      var d = dataOf(m) || {}, x = byId(d.topics, id); if (!x) return null;
      var body = list(x.body).length ? list(x.body).map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') : x.body ? '<p>' + esc(x.body) + '</p>' : '';
      return { title: x.title, tabs: [['topic', x.title, (x.summary ? '<p class="lead">' + esc(x.summary) + '</p>' : '') + body + (x.source ? '<p class="kd-sub">' + esc(t('kdSource')) + ': ' + esc(x.source) + '</p>' : '')]] };
    });
    searchable(m, function (d) {
      return list(d.topics).map(function (x) { return { title: x.title, text: [x.summary].concat(list(x.body).length ? x.body : [x.body]), ref: m.drawer + ':' + x.id, route: m.route }; })
        .concat(list(d.colors).map(function (c) { return { title: c.name, text: [c.hex, c.role], route: m.route }; }));
    });
    return m;
  }
  K.checks.brand = function (d) {
    var out = dupes(d.colors, 'colors').concat(dupes(d.topics, 'topics')), cfg = (H.config && H.config.tokens) || {};
    list(d.colors).forEach(function (c, i) { if (!HEX.test(c.hex)) out.push('colors[' + i + '] (' + c.id + '): hex "' + c.hex + '" is not #rgb or #rrggbb'); });
    list(d.pairs).forEach(function (p, i) {
      var a = byId(d.colors, p.fg), b = byId(d.colors, p.bg);
      if (!a || !b) { out.push('pairs[' + i + ']: ' + (!a ? 'fg "' + p.fg + '"' : 'bg "' + p.bg + '"') + ' is no colour'); return; }
      if (p.need != null && RANK[p.need] == null) { out.push('pairs[' + i + ']: need "' + p.need + '" is not AAA, AA or large'); return; }
      var r = contrast(a.hex, b.hex);
      if (r && p.need && RANK[r.verdict] < RANK[p.need]) out.push('pairs[' + i + ']: ' + a.name + ' on ' + b.name + ' is ' + r.shown + ', below the ' + p.need + ' it needs');
    });
    /* the hub's own accent is the brand's colour, not a hand-copied twin that drifts */
    out = out.concat(badLinks(d.downloads, 'downloads'));
    if (d.accent) { var c = byId(d.colors, d.accent); if (!c) out.push('accent "' + d.accent + '" is no colour'); else if (cfg.accent && String(cfg.accent).toLowerCase() !== String(c.hex).toLowerCase()) out.push('the config\'s tokens.accent ' + cfg.accent + ' is not ' + c.name + ' (' + c.hex + ')'); }
    return out;
  };

  /* ─── asset library ─── */
  var IMG = /^data:image\/|\.(png|jpe?g|gif|webp|avif|svg)(\?.*)?$/i;
  function assets(route, opts) {
    var m = K.mount('assets', route, opts, 'asset');
    var typesOf = function (d) { var out = list(d.types).slice(); list(d.items).forEach(function (x) { if (x.type && !byId(out, x.type)) out.push({ id: x.type, label: x.type }); }); return out; };
    var typeLabel = function (d, id) { var x = byId(typesOf(d), id); return x ? x.label : id || ''; };
    var thumb = function (x) { var src = safe(x.preview || (IMG.test(x.href || '') ? x.href : '')); return src && IMG.test(src) ? '<img src="' + esc(src) + '" alt="" loading="lazy">' : ''; };
    H.route(route, function (rest, q) {
      var d = dataOf(m) || {}, types = typesOf(d), cur = byId(types, q.type) ? q.type : null, items = list(d.items).filter(function (x) { return !cur || x.type === cur; });
      var counts = types.map(function (x) { return { id: x.id, label: x.label, n: list(d.items).filter(function (i) { return i.type === x.id; }).length }; });
      return head(m, d) + (types.length > 1 ? pills(m, 'type', cur, counts, list(d.items).length) : '') + (!items.length ? empty() : '<div class="as-grid">' + items.map(function (x) {
        var th = thumb(x);
        return '<div class="as-card"' + P.ref(m.drawer, x.id) + '><div class="as-thumb">' + (th || '<span>' + esc(typeLabel(d, x.type)) + '</span>') + '</div><b>' + esc(x.name) + '</b><span class="kd-sub">' + esc([typeLabel(d, x.type), x.size].filter(Boolean).join(' · ')) + '</span>' + (x.status === 'planned' ? chip(t('kdPlanned')) : '') + '</div>';
      }).join('') + '</div>');
    });
    H.drawer(m.drawer, function (id) {
      var d = dataOf(m) || {}, x = byId(d.items, id); if (!x) return null;
      var h = safe(x.href), th = thumb(x), where = list(x.where);
      return { title: x.name, sub: esc(typeLabel(d, x.type)), tabs: [['asset', typeLabel(d, x.type) || x.name,
        '<div class="as-preview">' + (th || '<p class="empty">' + esc(t('asNoPreview')) + '</p>') + '</div>' + (x.about ? '<p>' + esc(x.about) + '</p>' : '') +
        P.kv([[t('asType'), esc(typeLabel(d, x.type))], [t('asFile'), x.href ? '<code>' + esc(String(x.href).slice(0, 120)) + '</code>' : ''], [t('asSize'), esc(x.size || '')], [t('kdSource'), esc(x.source || '')]]) +
        (where.length ? '<h3>' + esc(t('asWhere')) + '</h3><ul class="kd-links">' + where.map(function (w) { return '<li>' + (typeof w === 'string' ? esc(w) : link(w)) + '</li>'; }).join('') + '</ul>' : '') +
        (h && x.status !== 'planned' ? '<p class="kd-do"><a class="btn" href="' + esc(h) + '" download>' + esc(t('kdDownload')) + '</a> <a class="btn" href="' + esc(h) + '" target="_blank" rel="noopener">' + esc(t('kdOpenLink')) + '</a></p>' : x.status === 'planned' ? '<p>' + chip(t('kdPlanned')) + '</p>' : '')]] };
    });
    searchable(m, function (d) { return list(d.items).map(function (x) { return { title: x.name, text: [x.about, x.type, x.source].concat(list(x.where).map(function (w) { return typeof w === 'string' ? w : w && w.label; })), ref: m.drawer + ':' + x.id, route: m.route }; }); });
    return m;
  }
  K.checks.assets = function (d) {
    var out = dupes(d.items, 'items'), types = idsOf(d.types);
    list(d.items).forEach(function (x, i) {
      if (!x.name) out.push('items[' + i + '] has no name');
      if (types.length && x.type && types.indexOf(x.type) < 0) out.push('items[' + i + '] (' + x.id + '): type "' + x.type + '" is not in types');
      if (!x.href && x.status !== 'planned') out.push('items[' + i + '] (' + x.id + '): no href, and not planned');
      if (x.href && !safe(x.href)) out.push('items[' + i + '] (' + x.id + '): href scheme is not allowed');
      out = out.concat(badLinks(list(x.where).filter(function (w) { return w && typeof w === 'object'; }), 'items[' + i + '] (' + x.id + ') where'));
    });
    return out;
  };

  /* ─── tasks with history ─── */
  var sources = [];
  var DEFAULT_STATUSES = [['open', 'tsOpen'], ['doing', 'tsDoing'], ['decide', 'tsDecide'], ['later', 'tsLater'], ['done', 'tsDone', true]];
  var taskKind = function () { return K.list.filter(function (m) { return m.kind === 'tasks'; })[0] || null; };
  function statuses(d) {
    var s = list(d && d.statuses);
    return s.length ? s : DEFAULT_STATUSES.map(function (x) { return { id: x[0], label: t(x[1]), done: !!x[2], tone: x[2] ? 'ok' : '' }; });
  }
  /* every task the table shows: the hub's data first, then each source's, an id taken once */
  function allTasks() {
    var m = taskKind(), d = m ? dataOf(m) || {} : {}, seen = {}, out = [];
    var add = function (x, src) { if (!x || x.id == null || seen[x.id]) { if (x && seen[x.id] && window.console) console.warn('hub tasks: id "' + x.id + '" is taken; the second is left out'); return; } seen[x.id] = 1; out.push(Object.assign({}, x, { _src: src || null })); };
    list(d.items).forEach(function (x) { add(x); });
    sources.forEach(function (s) { var rows = []; try { rows = list(s.rows()); } catch (e) {} rows.forEach(function (x) { add(x, s); }); });
    return out;
  }
  var lastAt = function (x) { var h = list(x.history), l = h[h.length - 1]; return (l && l.at) || x.at || ''; };
  function isDone(d, x) { var s = byId(statuses(d), x.status); return !!(s && s.done); }
  var owners = function (o) { return String(o || '').split(/\s*[·+\/,&]\s*/).map(function (s) { return norm(s.replace(/\(.*?\)/g, '').trim()); }).filter(Boolean); };
  function tasks(route, opts) {
    var m = K.mount('tasks', route, opts, 'task');
    var stChip = function (d, id) { var s = byId(statuses(d), id); return chip(s ? s.label : id, s && (s.tone || (s.done ? 'ok' : ''))); };
    H.route(route, function (rest, q) {
      /* no ?s= shows what is not done; ?s=all everything; ?s=<status> that status, an 'open' status among them */
      var d = dataOf(m) || {}, S = statuses(d), all = allTasks(), cur = q.s === 'all' || byId(S, q.s) ? q.s : null;
      var shown = all.filter(function (x) { return cur === 'all' ? true : cur == null ? !isDone(d, x) : x.status === cur; });
      var order = function (x) { var i = idsOf(S).indexOf(x.status); return i < 0 ? 99 : i; };
      shown.sort(function (a, b) { return order(a) - order(b) || String(lastAt(b)).localeCompare(String(lastAt(a))); });
      var counts = [{ id: 'all', label: t('kdAll'), n: all.length }].concat(S.map(function (s) { return { id: s.id, label: s.label, n: all.filter(function (x) { return x.status === s.id; }).length }; }));
      var nav = '<nav class="kd-pills" aria-label="' + esc(t('kdFilter')) + '">' + [{ id: null, label: t('tsOpenItems'), n: all.filter(function (x) { return !isDone(d, x); }).length }].concat(counts).map(function (x) {
        return '<a href="' + esc(H.hashFor(m.route, x.id == null ? {} : { s: x.id })) + '"' + (x.id === cur ? ' aria-current="page"' : '') + '>' + esc(x.label) + ' <span class="cnt">' + x.n + '</span></a>';
      }).join('') + '</nav>';
      var streams = all.some(function (x) { return x.stream; });
      var cols = [t('tsTask'), t('tsStatus'), t('tsWith')].concat(streams ? [t('tsStream')] : []).concat([t('tsUpdated')]);
      return head(m, d) + nav + (!shown.length ? empty() : P.table(cols, shown.map(function (x) {
        return '<tr' + P.ref(m.drawer, x.id) + '><td>' + esc(x.title) + (x._src && x._src.label ? ' ' + chip(x._src.label) : '') + '</td><td>' + stChip(d, x.status) + '</td><td>' + esc(x.owner || '') + '</td>' + (streams ? '<td>' + esc(x.stream || '') + '</td>' : '') + '<td>' + esc(day(lastAt(x))) + '</td></tr>';
      }), null, { stack: true }));
    });
    H.drawer(m.drawer, function (id) {
      var d = dataOf(m) || {}, x = allTasks().filter(function (r) { return r.id === id; })[0]; if (!x) return null;
      var S = statuses(d), hist = list(x.history).slice().reverse(), src = x._src, can = src && typeof src.update === 'function';
      var first = list(x.history)[0];
      return { title: x.title, sub: stChip(d, x.status), tabs: [['task', t('tsTask'),
        P.kv([[t('tsStatus'), stChip(d, x.status)], [t('tsWith'), esc(x.owner || '')], [t('tsStream'), esc(x.stream || '')], [t('tsAdded'), esc([day(x.at || (first && first.at)), first && first.by].filter(Boolean).join(' · '))], [t('tsFrom'), src && src.label ? esc(src.label) : '']]) +
        (x.detail ? '<p>' + esc(x.detail) + '</p>' : '') +
        (can ? '<div class="ts-do" role="group" aria-label="' + esc(t('tsSetStatus')) + '" data-pick-pass>' + S.map(function (s) { var on = s.id === x.status; return '<button type="button" class="btn" data-ts-set="' + esc(s.id) + '" data-ts-id="' + esc(x.id) + '" aria-pressed="' + on + '"' + (on ? ' disabled' : '') + '>' + esc(s.label) + '</button>'; }).join('') + '</div>' : '') +
        '<h3>' + esc(t('tsHistory')) + '</h3>' + (hist.length ? '<ol class="ts-hist" reversed>' + hist.map(function (h) {
          var s = byId(S, h.status);
          return '<li><span class="kd-sub">' + esc(day(h.at)) + '</span> ' + esc(s ? s.label : h.status || '') + (h.by ? ' · ' + esc(h.by) : '') + (h.note ? ': ' + esc(h.note) : '') + '</li>';
        }).join('') + '</ol>' : '<p class="empty">' + esc(t('tsNoHistory')) + '</p>')]] };
    });
    searchable(m, function () { return allTasks().map(function (x) { return { title: x.title, text: [x.detail, x.owner, x.stream].concat(list(x.history).map(function (h) { return h.note; })), ref: m.drawer + ':' + x.id, route: m.route }; }); });
    return m;
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-ts-set]'); if (!b || b.disabled) return;
    var id = b.getAttribute('data-ts-id'), x = allTasks().filter(function (r) { return r.id === id; })[0], src = x && x._src;
    if (!src || !src.update) return;
    b.disabled = true;
    Promise.resolve().then(function () { return src.update(id, { status: b.getAttribute('data-ts-set') }); }).then(function () { if (H.search && H.search.reset) H.search.reset(); H.render(); }, function (err) { b.disabled = false; H.say(String(err && err.message || err)); });
  });
  K.checks.tasks = function (d) {
    var out = dupes(d.items, 'items'), S = statuses(d), ids = idsOf(S);
    if (list(d.statuses).length) out = out.concat(dupes(d.statuses, 'statuses'));
    if (ids.indexOf('all') >= 0) out.push('statuses: the id "all" is taken by the filter that shows every item');
    list(d.items).forEach(function (x, i) {
      var at = 'items[' + i + '] (' + x.id + ')', h = list(x.history);
      if (!x.title) out.push(at + ' has no title');
      if (ids.indexOf(x.status) < 0) out.push(at + ': status "' + x.status + '" is not in statuses (' + ids.join(', ') + ')');
      if (!dateOk(x.at)) out.push(at + ': at "' + x.at + '" is not a date');
      h.forEach(function (e, j) {
        if (ids.indexOf(e.status) < 0) out.push(at + ': history[' + j + '] status "' + e.status + '" is not in statuses');
        if (!e.at || !dateOk(e.at)) out.push(at + ': history[' + j + '] has no date');
        if (j && e.at && h[j - 1].at && String(e.at) < String(h[j - 1].at)) out.push(at + ': history[' + j + '] is older than the entry before it (add entries at the end)');
      });
      if (h.length && h[h.length - 1].status !== x.status) out.push(at + ': status is "' + x.status + '" but the last history entry says "' + h[h.length - 1].status + '"');
    });
    return out;
  };
  H.tasks = {
    /* items kept elsewhere join the same table: { label, rows() -> items, update?(id, { status }) -> promise }. The store calls
     * Hub.search.reset() and Hub.render() when its rows change (a status set here does both). An id already taken is left out. */
    source: function (src) { if (src && typeof src.rows === 'function') sources.push(src); return src; },
    all: function () { return allTasks().map(function (x) { var o = Object.assign({}, x); delete o._src; return o; }); },
    /* open items, or those of one owner (an id, a name or an alias; an owner field may name several, split by · + / , &) */
    open: function (who) {
      var m = taskKind(), d = m ? dataOf(m) || {} : {}, names = who == null ? null : [].concat(who).map(norm);
      return allTasks().filter(function (x) { return !isDone(d, x) && (!names || owners(x.owner).some(function (o) { return names.indexOf(o) >= 0; })); }).map(function (x) { var o = Object.assign({}, x); delete o._src; return o; });
    },
    statuses: function () { var m = taskKind(); return statuses(m ? dataOf(m) : null); }
  };

  /* ─── people: who is who, and what each has open ─── */
  function people(route, opts) {
    var m = K.mount('people', route, opts, 'person');
    function owes(p) {
      var tk = taskKind(), out = [];
      if (tk) H.tasks.open([p.id, p.name].concat(list(p.aliases))).forEach(function (x) { out.push({ title: x.title, ref: tk.drawer + ':' + x.id, status: x.status, since: x.at || (list(x.history)[0] || {}).at }); });
      if (m.opts.owes) { try { out = out.concat(list(m.opts.owes(p))); } catch (e) {} }
      return out;
    }
    H.route(route, function () {
      var d = dataOf(m) || {}, ppl = list(d.people);
      return head(m, d) + (!ppl.length ? empty() : P.table([t('pePerson'), t('peOrg'), t('peRole'), t('peOpen')], ppl.map(function (p) {
        return '<tr' + P.ref(m.drawer, p.id) + '><td>' + esc(p.name) + '</td><td>' + esc(p.org || '') + '</td><td>' + esc(p.role || '') + '</td><td class="num">' + owes(p).length + '</td></tr>';
      }), [3], { stack: true }));
    });
    H.drawer(m.drawer, function (id) {
      var d = dataOf(m) || {}, p = byId(d.people, id); if (!p) return null;
      var o = owes(p), tk = taskKind(), td = tk ? dataOf(tk) : null;
      return { title: p.name, sub: esc([p.role, p.org].filter(Boolean).join(' · ')), tabs: [['person', p.name,
        P.kv([[t('peOrg'), esc(p.org || '')], [t('peRole'), esc(p.role || '')]]) + (p.about ? '<p>' + esc(p.about) + '</p>' : '') +
        '<h3>' + esc(t('peOpenWith')) + '</h3>' + (o.length ? '<ul class="kd-links">' + o.map(function (x) {
          var s = x.status ? byId(statuses(td), x.status) : null;
          return '<li>' + (x.ref ? '<button type="button" class="linkbtn" data-d="' + esc(x.ref) + '">' + esc(x.title) + '</button>' : esc(x.title)) + (x.status ? ' ' + chip(s ? s.label : x.status) : '') + (x.since ? ' <span class="kd-sub">' + esc(day(x.since)) + '</span>' : '') + '</li>';
        }).join('') + '</ul>' : '<p class="empty">' + esc(t('peNone')) + '</p>')]] };
    });
    searchable(m, function (d) { return list(d.people).map(function (p) { return { title: p.name, text: [p.org, p.role, p.about].concat(list(p.aliases)), ref: m.drawer + ':' + p.id, route: m.route }; }); });
    return m;
  }
  K.checks.people = function (d) {
    var out = dupes(d.people, 'people'), seen = {};
    list(d.people).forEach(function (p, i) {
      if (!p.name) out.push('people[' + i + '] has no name');
      [p.id, p.name].concat(list(p.aliases)).filter(Boolean).map(norm).forEach(function (n) { if (seen[n] != null && seen[n] !== i) out.push('people[' + i + '] (' + p.id + '): "' + n + '" also names people[' + seen[n] + ']'); seen[n] = i; });
    });
    return out;
  };
  /* a person by id, for other kinds (the journey map's owners): { name, ref } or null */
  K.person = function (id) {
    var m = K.list.filter(function (x) { return x.kind === 'people'; })[0], p = m ? byId(list((dataOf(m) || {}).people), id) : null;
    return p ? { name: p.name, role: p.role, ref: m.drawer + ':' + p.id } : null;
  };

  K.glossary = glossary; K.brand = brand; K.assets = assets; K.people = people; K.tasks = tasks;
  K.contrast = contrast; K.cmyk = function (h) { return HEX.test(h) ? cmyk(h) : null; };
})();
