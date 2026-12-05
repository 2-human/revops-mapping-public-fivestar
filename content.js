/* Five Star hub: the text of each crawled page, loaded only when a page is opened (Evidence › Content inventory). Public page
 * code: it holds no data.
 *
 *   window.HubContent.get(host) -> Promise<{ <row>: markdown }>   one site's text, by inventory row number
 *   window.HubContent.html(md)  -> string                         a small, safe Markdown renderer (escapes first)
 *
 * Published hub: data/content/<site>.enc, written by tools/fivestar-hub/publish.sh with the same per-publish key as
 * data/bundle.enc (AES-256-GCM, then gunzip, then JSON { path: file text }), opened with the signed-in account's key ring
 * (HubAuth.gateKeys). Local preview: data/content/<site>.json as plain JSON (tools/fivestar-web/build.py writes it). */
(function () {
  var A = window.HubAuth, cache = {};
  var gated = !!window.HUB_GATED;
  var b64 = function (s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  function unlock(raw, env) {
    return crypto.subtle.importKey('raw', b64(raw), 'AES-GCM', false, ['decrypt'])
      .then(function (key) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(env.iv) }, key, b64(env.ct)); })
      .then(function (gz) { return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); })
      .then(JSON.parse);
  }
  function file(host) { return 'data/content/' + host.replace(/\./g, '-'); }
  function get(host) {
    if (cache[host]) return cache[host];
    var p;
    if (!gated) p = fetch(file(host) + '.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    else p = fetch(file(host) + '.enc', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (env) {
      return A.gateKeys().then(function (keys) {
        return (keys || []).reduce(function (q, k) { return q.catch(function () { return unlock(k, env); }); }, Promise.reject(new Error('no key opens ' + host)));
      });
    }).then(function (files) { return JSON.parse(files[file(host) + '.json']); });
    cache[host] = p.catch(function (e) { delete cache[host]; throw e; });
    return cache[host];
  }
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  function inline(s) {
    return esc(s)
      .replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;.*?&quot;)?\)/g, function (m, alt, u) { return /^https?:/.test(u) ? '<a href="' + u + '" target="_blank" rel="noopener">[' + (alt || 'image') + ']</a>' : ''; })
      .replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;.*?&quot;)?\)/g, function (m, t, u) { return /^(https?:|mailto:)/.test(u) ? '<a href="' + u + '" target="_blank" rel="noopener">' + t + '</a>' : t; })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  }
  function html(md) {
    var out = [], list = null, para = [];
    var flush = function () { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } if (list) { out.push('</' + list + '>'); list = null; } };
    String(md || '').split('\n').forEach(function (line) {
      var h = /^(#{1,6})\s+(.*)$/.exec(line), li = /^\s*[-*+]\s+(.*)$/.exec(line), ol = /^\s*\d+\.\s+(.*)$/.exec(line);
      if (!line.trim()) return flush();
      if (h) { flush(); var n = Math.min(6, h[1].length + 2); out.push('<h' + n + '>' + inline(h[2]) + '</h' + n + '>'); return; }
      if (li || ol) { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } var k = li ? 'ul' : 'ol'; if (list !== k) { if (list) out.push('</' + list + '>'); out.push('<' + k + '>'); list = k; } out.push('<li>' + inline((li || ol)[1]) + '</li>'); return; }
      if (/^>\s?/.test(line)) { flush(); out.push('<blockquote>' + inline(line.replace(/^>\s?/, '')) + '</blockquote>'); return; }
      if (list) { out.push('</' + list + '>'); list = null; }
      para.push(line.trim());
    });
    flush();
    return out.join('');
  }
  window.HubContent = { get: get, html: html };
})();
