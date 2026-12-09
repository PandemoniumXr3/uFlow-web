/* Founder dashboard: sign-in, list, update, import, CSV. All tester text is written with textContent only. */
(function () {
  'use strict';
  var cfg = window.UFLOW_CLOUD;
  var L = window.FounderLogic;
  var base = cfg.url.replace(/\/+$/, '');
  var session = null; // {access_token, refresh_token}; kept in this tab only
  var rows = [];
  var log = [];        // delivery log rows (beta_email_log)
  var index = {};      // registration id -> e-mail state, built from the log
  var selected = {};   // registration id -> true
  var shownIds = [];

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

  function signOut() { session = null; rows = []; log = []; index = {}; selected = {}; store(null); $('app').classList.add('hidden'); $('login').classList.remove('hidden'); $('rows').textContent = ''; }

  function start() {
    $('login').classList.add('hidden'); $('app').classList.remove('hidden'); $('board').classList.add('hidden'); $('denied').classList.add('hidden');
    request('/rest/v1/rpc/is_beta_admin', { method: 'POST', body: {} }).then(function (isAdmin) {
      if (isAdmin !== true) { $('denied').classList.remove('hidden'); say($('msg'), ''); return; }
      $('board').classList.remove('hidden'); checkEmailSetup(); return reload();
    }).catch(function (e) { say($('msg'), e.message, 'bad'); });
  }

  function reload() {
    say($('msg'), 'Loading…', 'muted');
    return request('/rest/v1/beta_registrations?select=*&order=created_at.desc&limit=5000').then(function (data) { rows = data || []; })
      .then(function () {
        // The delivery log is optional: if e-mail is not set up yet the table is simply empty. Registrations always load.
        return request('/rest/v1/beta_email_log?select=id,registration_id,email,kind,status,attempts,last_error,sent_at,created_at,origin,campaign&order=id.desc&limit=3000')
          .then(function (data) { log = data || []; }, function () { log = []; });
      })
      .then(function () { index = L.emailIndex(log); say($('msg'), ''); render(); renderLog(); })
      .catch(function (e) { say($('msg'), 'Could not load: ' + e.message, 'bad'); });
  }

  function filters() {
    return { q: $('q').value, platform: $('fPlatform').value, status: $('fStatus').value, install: $('fInstall').value, feedback: $('fFeedback').value, review: $('fReview').value, duplicates: $('fDup').checked, email: $('fEmail').value, emailIndex: index };
  }

  function stat(label, value) { var d = document.createElement('div'); d.className = 'card stat'; var b = document.createElement('b'); b.textContent = value; var s = document.createElement('span'); s.textContent = label; d.appendChild(b); d.appendChild(s); return d; }

  function render() {
    var s = L.stats(rows);
    var sc = L.statusCounts(rows);
    var box = $('stats'); box.textContent = '';
    [['Total registrations', s.total], ['New (7 days)', s.new7], ['New (30 days)', s.new30], ['iOS testers', s.ios], ['Android waiting list', s.android], ['Other phone', s.other],
      ['Registered', sc.new], ['Invited', sc.invited], ['Installed', sc.installed], ['Testing', sc.testing], ['Feedback received', sc.feedback_received], ['Reviews left', s.reviewLeft]].forEach(function (p) { box.appendChild(stat(p[0], p[1])); });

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
    shownIds = shown.map(function (row) { return row.id; });
    shown.forEach(function (row) { body.appendChild(tr(row, groups)); });
    updateSelection();
  }

  function updateSelection() {
    var n = rows.filter(function (row) { return selected[row.id]; }).length;
    $('selCount').textContent = n ? n + ' selected' : '';
    $('selectAll').checked = shownIds.length > 0 && shownIds.every(function (id) { return selected[id]; });
  }

  function td(child) { var c = document.createElement('td'); if (typeof child === 'string') c.textContent = child; else if (child) c.appendChild(child); return c; }

  function select(row, field, options) {
    var el = document.createElement('select');
    var current = field === 'status' ? L.statusKey(row.status) : row[field];
    options.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; if (current === o[0]) op.selected = true; el.appendChild(op); });
    el.addEventListener('change', function () { patch(row, field, el.value, el); });
    return el;
  }

  function tr(row, groups) {
    var r = document.createElement('tr');
    var box = document.createElement('input'); box.type = 'checkbox'; box.style.minHeight = 'auto'; box.checked = !!selected[row.id]; box.setAttribute('aria-label', 'Select ' + row.email);
    box.addEventListener('change', function () { if (box.checked) selected[row.id] = true; else delete selected[row.id]; updateSelection(); });
    r.appendChild(td(box));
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
    r.appendChild(td(select(row, 'status', L.STATUS_OPTIONS)));
    var em = document.createElement('div'); em.style.fontSize = '.8rem'; em.textContent = L.emailSummary(row, index);
    var entry = index[row.id];
    if (entry && ((entry.confirmation.status === 'failed' && entry.confirmation.last_error) || (entry.invitation.status === 'failed' && entry.invitation.last_error))) {
      em.className = 'bad'; em.title = (entry.confirmation.last_error || entry.invitation.last_error);
    }
    r.appendChild(td(em));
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
    if (L.looksLikeCsv(text)) return L.csvToImportRows(text);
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
      [r.email, r.name || '(no name)', r.platform || 'ios', (r.features || []).join(', '), r.created_at ? new Date(r.created_at).toLocaleString() : 'unknown (today)', r.status ? L.statusLabel(r.status) : 'Registered'].forEach(function (v) { var c = document.createElement('td'); c.textContent = v; tr.appendChild(c); });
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


  /* ------------------------------------------------------------------ e-mail tools ------------------------------------------------------------------ */
  var FN = base + '/functions/v1/beta-email';

  function fnCall(body, retry) {
    return fetch(FN, { method: 'POST', headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : cfg.anonKey) }, body: JSON.stringify(body) }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (json) {
        if (res.status === 403 && session && session.refresh_token && !retry) return refresh().then(function () { return fnCall(body, true); });
        if (!res.ok) {
          var msg = json && json.error === 'email_not_configured' ? 'Sending is not set up yet: the Resend key is missing in Supabase. Queued emails wait and nothing is lost.'
            : json && json.error === 'not_allowed' ? 'Not allowed: sign in with the founder account.' : ((json && json.error) || ('HTTP ' + res.status));
          var err = new Error(msg); err.code = json && json.error; throw err;
        }
        return json;
      });
    }, function () { throw new Error('Could not reach the email function (is it deployed?).'); });
  }

  function checkEmailSetup() {
    $('emailState').className = 'muted'; $('emailState').textContent = 'Checking email setup…';
    fnCall({ action: 'status' }).then(function (j) {
      $('emailState').className = j.configured ? 'ok' : 'warn';
      $('emailState').textContent = j.configured ? 'Sending is configured. From: ' + j.from + ' · Replies go to: ' + j.reply_to + ' · New-registration notices go to: ' + j.founder_notice_to
        : 'Sending is NOT configured yet (the Resend key is missing in Supabase). Registrations are saved and their emails wait in the queue.';
    }, function (e) { $('emailState').className = 'warn'; $('emailState').textContent = 'Email function not reachable: ' + e.message + ' Registrations are unaffected.'; });
  }

  function selectedIds() { return rows.filter(function (row) { return selected[row.id]; }).map(function (row) { return row.id; }); }

  function processNow() {
    return fnCall({ action: 'process', scope: 'all' }).then(function (r) {
      return reload().then(function () { return r; });
    });
  }

  function describe(res) {
    var parts = [res.queued + ' queued'];
    if (res.already_exists) parts.push(res.already_exists + ' already had this email (use "Resend" to send again)');
    if (res.already_invited) parts.push(res.already_invited + ' already invited (tick "Force resend" to send again)');
    if (res.unsubscribed) parts.push(res.unsubscribed + ' unsubscribed (never emailed)');
    if (res.missing) parts.push(res.missing + ' not found');
    return parts.join(', ');
  }

  function queueEmail(kind, force) {
    var ids = selectedIds(), msg = $('emailMsg');
    if (!ids.length) { say(msg, 'Tick at least one tester in the table first.', 'bad'); return; }
    var campaign = $('campaign').value.trim(), subject = $('subject').value.trim(), message = $('message').value.trim();
    if ((kind === 'invitation' || kind === 'announcement') && !campaign) { say(msg, 'Give this send a campaign name (for example wave-2). It is how duplicates are prevented.', 'bad'); return; }
    if (kind === 'announcement' && (!subject || !message)) { say(msg, 'An announcement needs a subject and a message.', 'bad'); return; }
    var label = { confirmation: 'confirmation', invitation: 'invitation', announcement: 'announcement' }[kind];
    if (!window.confirm('Send ' + (force ? 'AGAIN: ' : '') + ids.length + ' ' + label + ' email(s) to real people now?')) return;
    say(msg, 'Queueing…', 'muted');
    request('/rest/v1/rpc/beta_admin_queue_email', { method: 'POST', body: { p_ids: ids, p_kind: kind, p_campaign: campaign || null, p_force: !!force, p_subject: subject || null, p_message: message || null } })
      .then(function (res) {
        var text = describe(res);
        if (!res.queued) { say(msg, 'Nothing sent: ' + text + '.', 'warn'); return; }
        say(msg, text + '. Sending…', 'muted');
        return processNow().then(function (r) { say(msg, text + '. Sent ' + r.sent + (r.retry ? ', ' + r.retry + ' will be retried' : '') + (r.failed ? ', ' + r.failed + ' failed' : '') + '.', r.failed || r.retry ? 'warn' : 'ok'); },
          function (e) { say(msg, text + '. Not sent yet: ' + e.message, 'warn'); return reload(); });
      })
      .catch(function (e) { say(msg, 'Not queued: ' + e.message, 'bad'); });
  }

  function markInvited() {
    var ids = selectedIds(), msg = $('emailMsg');
    if (!ids.length) { say(msg, 'Tick at least one tester first.', 'bad'); return; }
    if (!window.confirm('Mark ' + ids.length + ' tester(s) as already invited? Nothing is sent; they will never receive an automatic invitation.')) return;
    request('/rest/v1/rpc/beta_admin_mark_invited', { method: 'POST', body: { p_ids: ids, p_campaign: $('campaign').value.trim() || 'external' } })
      .then(function (res) { say(msg, res.marked + ' marked as invited.', 'ok'); return reload(); })
      .catch(function (e) { say(msg, 'Not saved: ' + e.message, 'bad'); });
  }

  function retryFailed() {
    var msg = $('emailMsg');
    request('/rest/v1/rpc/beta_admin_retry', { method: 'POST', body: {} }).then(function (n) {
      if (!n) { say(msg, 'No failed emails.', 'muted'); return; }
      say(msg, n + ' failed email(s) put back in the queue. Sending…', 'muted');
      return processNow().then(function (r) { say(msg, 'Sent ' + r.sent + (r.retry ? ', ' + r.retry + ' will be retried' : '') + (r.failed ? ', ' + r.failed + ' failed again' : '') + '.', r.failed || r.retry ? 'warn' : 'ok'); });
    }).catch(function (e) { say(msg, e.message, 'bad'); });
  }

  function renderLog() {
    var body = $('logRows'); body.textContent = '';
    log.slice(0, 100).forEach(function (e) {
      var r = document.createElement('tr');
      var cls = e.status === 'failed' ? 'bad' : e.status === 'sent' ? 'ok' : 'muted';
      var st = document.createElement('span'); st.className = cls; st.textContent = e.status + (e.origin === 'external' ? ' (outside system)' : '');
      [new Date(e.sent_at || e.created_at).toLocaleString(), e.email, e.kind + (e.campaign ? ' · ' + e.campaign : ''), st, String(e.attempts), e.last_error || ''].forEach(function (v) { r.appendChild(td(v)); });
      body.appendChild(r);
    });
  }

  function addTester() {
    var msg = $('addMsg'), email = $('addEmail').value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { say(msg, 'Enter a valid email address.', 'bad'); return; }
    var row = { email: email, name: $('addName').value.trim(), language: $('addLanguage').value, platform: $('addPlatform').value, status: $('addStatus').value };
    $('addBtn').disabled = true; say(msg, 'Adding…', 'muted');
    request('/rest/v1/rpc/beta_admin_import', { method: 'POST', body: { rows: [row] } }).then(function (res) {
      if (!res.inserted) { say(msg, 'That address is already registered; nothing was changed.', 'warn'); return; }
      $('addEmail').value = ''; $('addName').value = '';
      return reload().then(function () {
        var added = rows.filter(function (r) { return r.email === email; })[0];
        if (!$('addConfirm').checked || !added) { say(msg, 'Added.', 'ok'); return; }
        return request('/rest/v1/rpc/beta_admin_queue_email', { method: 'POST', body: { p_ids: [added.id], p_kind: 'confirmation', p_campaign: null, p_force: false, p_subject: null, p_message: null } })
          .then(function () { return processNow(); })
          .then(function (r) { say(msg, 'Added. Confirmation: sent ' + r.sent + (r.retry ? ', will be retried' : '') + '.', 'ok'); },
            function (e) { say(msg, 'Added. The confirmation is queued but not sent yet: ' + e.message, 'warn'); });
      });
    }).catch(function (e) { say(msg, 'Not added: ' + e.message, 'bad'); }).then(function () { $('addBtn').disabled = false; });
  }

  $('signin').addEventListener('click', signIn);
  $('password').addEventListener('keydown', function (e) { if (e.key === 'Enter') signIn(); });
  $('signout').addEventListener('click', signOut);
  $('refresh').addEventListener('click', reload);
  $('exportCsv').addEventListener('click', function () { download('uflow-beta-registrations-' + new Date().toISOString().slice(0, 10) + '.csv', L.toCsv(L.exportRows(L.filterRows(rows, filters()), index))); });
  $('previewBtn').addEventListener('click', showPreview);
  $('importBtn').addEventListener('click', runImport);
  $('cancelImport').addEventListener('click', function () { pending = null; $('preview').classList.add('hidden'); });
  ['q', 'fPlatform', 'fStatus', 'fEmail', 'fInstall', 'fFeedback', 'fReview', 'fDup'].forEach(function (id) { $(id).addEventListener(id === 'q' ? 'input' : 'change', render); });

  $('selectAll').addEventListener('change', function () { var on = $('selectAll').checked; shownIds.forEach(function (id) { if (on) selected[id] = true; else delete selected[id]; }); render(); });
  $('sendConfirm').addEventListener('click', function () { queueEmail('confirmation', false); });
  $('resendConfirm').addEventListener('click', function () { queueEmail('confirmation', true); });
  $('sendInvite').addEventListener('click', function () { queueEmail('invitation', $('forceSend').checked); });
  $('sendAnnounce').addEventListener('click', function () { queueEmail('announcement', false); });
  $('markInvited').addEventListener('click', markInvited);
  $('retryFailed').addEventListener('click', retryFailed);
  $('processQueue').addEventListener('click', function () {
    var msg = $('emailMsg'); say(msg, 'Sending…', 'muted');
    processNow().then(function (r) { say(msg, 'Claimed ' + r.claimed + ': sent ' + r.sent + (r.retry ? ', ' + r.retry + ' will be retried' : '') + (r.failed ? ', ' + r.failed + ' failed' : '') + '.', r.failed ? 'warn' : 'ok'); }, function (e) { say(msg, e.message, 'bad'); });
  });
  $('testEmails').addEventListener('click', function () {
    var msg = $('emailMsg'); say(msg, 'Sending two test emails to the founder address…', 'muted');
    fnCall({ action: 'test' }).then(function (r) { say(msg, r.results.join(' · '), 'ok'); }, function (e) { say(msg, e.message, 'bad'); });
  });
  $('addBtn').addEventListener('click', addTester);
  $('csvFile').addEventListener('change', function () {
    var file = $('csvFile').files[0]; if (!file) return;
    if (file.size > 1000000) { say($('importMsg'), 'That file is too large (limit 1 MB).', 'bad'); return; }
    var reader = new FileReader();
    reader.onload = function () { $('importText').value = String(reader.result || ''); showPreview(); };
    reader.readAsText(file);
  });

  var saved = load();
  if (saved && saved.access_token) { session = saved; start(); }
})();
