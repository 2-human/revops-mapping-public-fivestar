/* Settings › Users (hub.config.js `after`; the route is registered in views.js and calls HubUsers.page()). Admins list,
 * add and remove the hub's accounts through the assistant's server (tools/fivestar-assistant/users.mjs, which holds the
 * Firebase admin rights; the page has none). Public page code: no data, and every word comes from HUB_DATA.ui (users*). */
(function () {
  var H = window.Hub, A = window.HubAuth, U = (window.HUB_DATA || {}).ui || {}, esc = H.esc;
  var SIGNED = window.HUB_GATED === true && !!(A && A.user);   /* the published hub; a local copy has no accounts */
  var base = String(((window.HUB_ASSISTANT || {}).endpoint) || '').replace(/\/chat$/, '');
  var me = A && A.user ? A.user : null, admin = !!(me && me.role === 'admin');
  var st = { list: null, error: '', msg: '', busy: false };
  var fill = function (s, o) { s = String(s || ''); Object.keys(o || {}).forEach(function (k) { s = s.split('{' + k + '}').join(o[k]); }); return s; };
  var when = function (t) { return t ? new Date(t).toLocaleDateString(H.config.locale || 'en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : U.usersNever; };

  function call(method, path, body) {
    return A.firebase().then(function (fb) { return fb.auth.currentUser.getIdToken(); }).then(function (tok) {
      return fetch(base + path, { method: method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: body ? JSON.stringify(body) : undefined });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j; }); });
  }
  function load() {
    return call('GET', '/users').then(function (j) { st.list = j.users; st.error = ''; }, function (e) { st.error = e.message; }).then(function () { if (onPage()) H.render(); });
  }
  var onPage = function () { return (H.state.route || location.hash).indexOf('/settings/users') >= 0; };
  var roleOptions = function (sel) { return ['client', 'team', 'admin'].map(function (r) { return '<option value="' + r + '"' + (r === sel ? ' selected' : '') + '>' + esc(U.usersRoleWords[r]) + '</option>'; }).join(''); };

  function page() {
    var head = '<div class="pagehead"><h1>' + esc(U.usersTitle) + '</h1></div><p class="lead">' + esc(U.usersLead) + '</p>';
    if (!SIGNED || !base) return head + '<p class="note">' + esc(U.usersLocal) + '</p>';
    if (!admin) return head + '<p class="note">' + esc(U.usersAdminOnly) + '</p>';
    if (st.list == null && !st.error) { load(); return head + '<p class="note">' + esc(U.usersLoading) + '</p>'; }
    var form = '<form class="users-form" data-users-add><h3>' + esc(U.usersAddTitle) + '</h3><div class="users-fields">' +
      '<label>' + esc(U.usersEmail) + '<input type="email" name="email" required autocomplete="off"></label>' +
      '<label>' + esc(U.usersName) + '<input type="text" name="name" autocomplete="off" maxlength="120"></label>' +
      '<label>' + esc(U.usersRole) + '<select name="role">' + roleOptions('client') + '</select></label>' +
      '<button type="submit" class="btn"' + (st.busy ? ' disabled' : '') + '>' + esc(st.busy ? U.usersSaving : U.usersSave) + '</button></div>' +
      '<p class="note" role="status">' + esc(st.msg || U.usersNote) + '</p></form>';
    if (st.error) return head + form + '<p class="note">' + esc(fill(U.usersFailed, { error: st.error })) + '</p>';
    var mine = (me.email || '').toLowerCase();
    var rows = st.list.map(function (u) {
      var self = u.email === mine, locked = u.owner || self;
      var access = u.disabled ? '<span class="chip">' + esc(U.usersRemovedTag) + '</span>' : u.role ? esc(U.usersRoleShort[u.role] || u.role) : '<span class="chip">' + esc(U.usersNoRole) + '</span>';
      var act = locked ? '<span class="note">' + esc(u.owner ? U.usersOwner : U.usersYou) + '</span>' : u.disabled ? '' : '<button type="button" class="btn" data-users-rm="' + esc(u.email) + '">' + esc(U.usersRemove) + '</button>';
      return '<tr' + (u.disabled ? ' class="users-off"' : '') + '><td>' + esc(u.email) + '</td><td>' + esc(u.name) + '</td><td>' + access + '</td><td>' + esc(when(u.lastSignIn)) + '</td><td>' + act + '</td></tr>';
    }).join('');
    return head + form + '<div class="tablewrap"><table><thead><tr>' + U.usersCol.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  document.addEventListener('submit', function (e) {
    var f = e.target.closest && e.target.closest('[data-users-add]'); if (!f) return; e.preventDefault();
    var body = { email: f.email.value.trim(), name: f.name.value.trim(), role: f.role.value };
    st.busy = true; st.msg = ''; H.render();
    call('POST', '/users', body).then(function (j) {
      st.msg = fill(U.usersSaved, { email: j.user.email, role: U.usersRoleShort[j.user.role] || j.user.role });
    }, function (x) { st.msg = x.message; }).then(function () { st.busy = false; return load(); });
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-users-rm]'); if (!b) return;
    var email = b.getAttribute('data-users-rm');
    if (!window.confirm(fill(U.usersRemoveConfirm, { email: email }))) return;
    b.disabled = true;
    call('POST', '/users/remove', { email: email }).then(function () { st.msg = fill(U.usersRemoved, { email: email }); }, function (x) { st.msg = x.message; }).then(load);
  });

  window.HubUsers = { page: page };
  if (onPage()) H.render();
})();
