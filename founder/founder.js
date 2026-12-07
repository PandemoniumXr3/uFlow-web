/* Founder dashboard: sign-in, list, update, import, CSV. All tester text is written with textContent only. */
(function () {
  'use strict';
  var cfg = window.UFLOW_CLOUD;
  var L = window.FounderLogic;
  var base = cfg.url.replace(/\/+$/, '');
  var session = null; // {access_token, refresh_token}; kept in this tab only
  var rows = [];

  function $(id) { return document.getElementById(id); }
  function say(el, text, cls) { el.textContent = text || ''; el.className = cls || ''; }
  function store(value) { try { if (value) sessionStorage.setItem('uflow-founder', JSON.stringify(value)); else sessionStorage.removeItem('uflow-founder'); } catch (e) { /* private mode */ } }
  function load() { try { return JSON.parse(sessionStorage.getItem('uflow-founder') || 'null'); } catch (e) { return null; } }

  function request(path, options, retry) {
    options = options || {};
    var headers = { apikey: cfg.anonKey, 'Content-Type': 'application/json' };
    if (session) headers.Authorization = 'Bearer ' + session.access_token;
    for (var key in (options.headers || {})) headers[key] = options.headers[key];
    return fetch(base + path, { method: options.method || 'GET', headers: headers, body: options.body ? JSON.stringify(options.body) : undefined }).then(function (res) {
      if (res.status === 401 && session && session.refresh_token && !retry) {
        return refresh().then(function () { return request(path, options, true); });
      }
      return res.text().then(function (text) {
        var json = null; try { json = text ? JSON.parse(text) : null; } catch (e) { /* not json */ }
        if (!res.ok) { var err = new Error((json && (json.message || json.msg || json.error_description)) || ('HTTP ' + res.status)); err.status = res.status; throw err; }
        return json;
      });
    });
  }

  function refresh() {
    return fetch(base + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: session.refresh_token }) })
      .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.access_token) throw new Error('expired'); session = { access_token: j.access_token, refresh_token: j.refresh_token }; store(session); }); })
      .catch(function () { signOut(); throw new Error('Session expired. Sign in again.'); });
  }

  function signIn() {
    var email = $('email').value.trim(); var password = $('password').value;
    if (!email || !password) { say($('loginMsg'), 'Enter your email and password.', 'bad'); return; }
    $('signin').disabled = true; say($('loginMsg'), 'Signing in…', 'muted');
    fetch(base + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email, password: password }) })
      .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.access_token) throw new Error('Wrong email or password.'); return j; }); })
      .then(function (j) { session = { access_token: j.access_token, refresh_token: j.refresh_token }; store(session); $('password').value = ''; $('who').textContent = email; start(); })
      .catch(function (e) { say($('loginMsg'), e.message, 'bad'); })
      .then(function () { $('signin').disabled = false; });
  }

  function signOut() { session = null; rows = []; store(null); $('app').classList.add('hidden'); $('login').classList.remove('hidden'); $('rows').textContent = ''; }

  function start() {
    $('login').classList.add('hidden'); $('app').classList.remove('hidden'); $('board').classList.add('hidden'); $('denied').classList.add('hidden');
    request('/rest/v1/rpc/is_beta_admin', { method: 'POST', body: {} }).then(function (isAdmin) {
      if (isAdmin !== true) { $('denied').classList.remove('hidden'); say($('msg'), ''); return; }
      $('board').classList.remove('hidden'); return reload();
    }).catch(function (e) { say($('msg'), e.message, 'bad'); });
  }

  function reload() {
    say($('msg'), 'Loading…', 'muted');
    return request('/rest/v1/beta_registrations?select=*&order=created_at.desc&limit=5000').then(function (data) { rows = data || []; say($('msg'), ''); render(); })
      .catch(function (e) { say($('msg'), 'Could not load: ' + e.message, 'bad'); });
  }

  function filters() {
    return { q: $('q').value, platform: $('fPlatform').value, status: $('fStatus').value, install: $('fInstall').value, feedback: $('fFeedback').value, review: $('fReview').value, duplicates: $('fDup').checked };
  }

  function stat(label, value) { var d = document.createElement('div'); d.className = 'card stat'; var b = document.createElement('b'); b.textContent = value; var s = document.createElement('span'); s.textContent = label; d.appendChild(b); d.appendChild(s); return d; }

  function render() {
    var s = L.stats(rows);
    var box = $('stats'); box.textContent = '';
    [['Total registrations', s.total], ['New (7 days)', s.new7], ['New (30 days)', s.new30], ['iOS testers', s.ios], ['Android waiting list', s.android], ['Other phone', s.other],
      ['Invited / active', s.invited], ['Installed', s.installed], ['Feedback received', s.feedbackReceived], ['Reviews left', s.reviewLeft]].forEach(function (p) { box.appendChild(stat(p[0], p[1])); });

    var t = L.trend(rows, 30); var max = Math.max.apply(null, t.map(function (d) { return d.n; }).concat([1]));
    var bars = $('trend'); bars.textContent = '';
    t.forEach(function (d) { var i = document.createElement('i'); i.style.height = Math.max(3, Math.round(d.n / max * 100)) + '%'; i.title = d.date + ': ' + d.n; bars.appendChild(i); });
    $('trendFrom').textContent = t[0].date; $('trendTo').textContent = t[t.length - 1].date + ' (max ' + max + '/day)';

    var dup = $('dupBanner');
    if (s.duplicateGroups || s.repeatedSubmissions) {
      dup.classList.remove('hidden');
      dup.textContent = '';
      var b = document.createElement('b'); b.className = 'warn'; b.textContent = 'Possible duplicates: ';
      dup.appendChild(b);
      dup.appendChild(document.createTextNode(s.duplicateGroups + ' address group(s) that look like the same person (+tag or Gmail dots), ' + s.repeatedSubmissions + ' address(es) that registered again. Tick "Duplicates only" to review.'));
    } else dup.classList.add('hidden');

    var shown = L.filterRows(rows, filters());
    var groups = L.duplicateGroups(rows);
    $('count').textContent = shown.length + ' of ' + rows.length + ' registrations';
    var body = $('rows'); body.textContent = '';
    shown.forEach(function (row) { body.appendChild(tr(row, groups)); });
  }

  function td(child) { var c = document.createElement('td'); if (typeof child === 'string') c.textContent = child; else if (child) c.appendChild(child); return c; }

  function select(row, field, options) {
    var el = document.createElement('select');
    options.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; if (row[field] === o[0]) op.selected = true; el.appendChild(op); });
    el.addEventListener('change', function () { patch(row, field, el.value, el); });
    return el;
  }

  function tr(row, groups) {
    var r = document.createElement('tr');
    r.appendChild(td(new Date(row.created_at).toLocaleString()));
    var who = document.createElement('div');
    var n = document.createElement('b'); n.textContent = row.name || '(no name)'; who.appendChild(n);
    who.appendChild(document.createElement('br'));
    who.appendChild(document.createTextNode(row.email));
    if (L.isDuplicate(row, groups)) { who.appendChild(document.createElement('br')); var p = document.createElement('span'); p.className = 'pill dup'; p.textContent = 'possible duplicate' + (row.duplicate_attempts ? ' · registered again ' + row.duplicate_attempts + '×' : ''); who.appendChild(p); }
    r.appendChild(td(who));
    r.appendChild(td(row.platform === 'android' ? 'Android (waiting list)' : row.platform === 'other' ? 'Other phone' : 'iOS'));
    var info = document.createElement('div');
    [['Features', (row.features || []).join(', ')], ['Uses now', row.current_app], ['Goal', row.goal], ['Note', row.note], ['Source/lang', [row.source, row.language].join(' · ')]].forEach(function (p) {
      if (!p[1]) return; var d = document.createElement('div'); var k = document.createElement('span'); k.className = 'muted'; k.textContent = p[0] + ': '; d.appendChild(k); d.appendChild(document.createTextNode(p[1])); info.appendChild(d);
    });
    r.appendChild(td(info));
    r.appendChild(td(select(row, 'status', [['new', 'Not invited'], ['invited', 'Invited'], ['active', 'Active'], ['declined', 'Declined']])));
    r.appendChild(td(select(row, 'install_status', [['not_installed', 'No'], ['installed', 'Installed']])));
    r.appendChild(td(select(row, 'feedback_status', [['none', 'None'], ['requested', 'Requested'], ['received', 'Received']])));
    r.appendChild(td(select(row, 'review_status', [['none', 'None'], ['requested', 'Requested'], ['left', 'Left']])));
    var note = document.createElement('textarea'); note.value = row.admin_notes || ''; note.maxLength = 4000;
    note.addEventListener('blur', function () { if (note.value !== (row.admin_notes || '')) patch(row, 'admin_notes', note.value || null, note); });
    r.appendChild(td(note));
    return r;
  }

  function patch(row, field, value, el) {
    var body = {}; body[field] = value;
    el.disabled = true;
    request('/rest/v1/beta_registrations?id=eq.' + encodeURIComponent(row.id), { method: 'PATCH', body: body, headers: { Prefer: 'return=representation' } })
      .then(function (data) {
        if (!data || !data.length) throw new Error('Not saved (no permission).');
        row[field] = data[0][field]; say($('msg'), 'Saved.', 'ok'); setTimeout(function () { if ($('msg').textContent === 'Saved.') say($('msg'), ''); }, 1500);
      })
      .catch(function (e) { say($('msg'), 'Not saved: ' + e.message, 'bad'); el.value = row[field] || ''; })
      .then(function () { el.disabled = false; });
  }

  function download(name, text) {
    var url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  var pending = null; // parsed rows waiting for the founder's confirmation

  function parseInput() {
    var text = $('importText').value;
    var fallback = $('importDate').value ? new Date($('importDate').value).toISOString() : '';
    if (/^\s*first name\b/im.test(text)) return L.parseFormSubmit(text, fallback);
    var parsed = L.parseImport(text);
    return { rows: parsed.rows, warnings: parsed.error ? [parsed.error === 'json' ? 'That is not valid JSON.' : 'Nothing to import.'] : [] };
  }

  function showPreview() {
    var res = parseInput();
    var body = $('previewRows'); body.textContent = '';
    pending = null; $('preview').classList.add('hidden'); say($('importMsg'), '');
    if (!res.rows.length) { say($('importMsg'), (res.warnings[0] || 'Nothing recognised in that text.'), 'bad'); return; }
    res.rows.forEach(function (r) {
      var tr = document.createElement('tr');
      [r.email, r.name || '(no name)', r.platform || 'ios', (r.features || []).join(', '), r.created_at ? new Date(r.created_at).toLocaleString() : 'unknown (today)'].forEach(function (v) { var c = document.createElement('td'); c.textContent = v; tr.appendChild(c); });
      body.appendChild(tr);
    });
    $('previewWarn').textContent = res.warnings.join(' ');
    $('preview').classList.remove('hidden');
    pending = res.rows;
  }

  function runImport() {
    if (!pending || !pending.length) return;
    $('importBtn').disabled = true; say($('importMsg'), 'Importing…', 'muted');
    request('/rest/v1/rpc/beta_admin_import', { method: 'POST', body: { rows: pending } })
      .then(function (res) { say($('importMsg'), res.inserted + ' added, ' + res.skipped_existing + ' already there.', 'ok'); $('importText').value = ''; pending = null; $('preview').classList.add('hidden'); return reload(); })
      .catch(function (e) { say($('importMsg'), 'Not imported: ' + e.message, 'bad'); })
      .then(function () { $('importBtn').disabled = false; });
  }

  $('signin').addEventListener('click', signIn);
  $('password').addEventListener('keydown', function (e) { if (e.key === 'Enter') signIn(); });
  $('signout').addEventListener('click', signOut);
  $('refresh').addEventListener('click', reload);
  $('exportCsv').addEventListener('click', function () { download('uflow-beta-registrations-' + new Date().toISOString().slice(0, 10) + '.csv', L.toCsv(L.filterRows(rows, filters()))); });
  $('previewBtn').addEventListener('click', showPreview);
  $('importBtn').addEventListener('click', runImport);
  $('cancelImport').addEventListener('click', function () { pending = null; $('preview').classList.add('hidden'); });
  ['q', 'fPlatform', 'fStatus', 'fInstall', 'fFeedback', 'fReview', 'fDup'].forEach(function (id) { $(id).addEventListener(id === 'q' ? 'input' : 'change', render); });

  var saved = load();
  if (saved && saved.access_token) { session = saved; start(); }
})();
