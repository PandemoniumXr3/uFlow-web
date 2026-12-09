/* Pure functions for the founder dashboard (no DOM, no network, no secrets). Unit-tested in release/founderDashboard.test.ts. */
(function (root) {
  'use strict';

  var DAY = 24 * 60 * 60 * 1000;

  function str(value) { return value == null ? '' : String(value); }

  /** Registrations from the last `days` days (based on created_at). */
  function newSince(rows, days, now) {
    var cutoff = (now == null ? Date.now() : now) - days * DAY;
    return rows.filter(function (row) { return new Date(row.created_at).getTime() >= cutoff; });
  }

  /** Same person registered more than once: same normalised address (email_key) or repeated submissions. */
  function duplicateGroups(rows) {
    var groups = {};
    rows.forEach(function (row) {
      var key = row.email_key || str(row.email).toLowerCase();
      (groups[key] = groups[key] || []).push(row);
    });
    return Object.keys(groups).filter(function (key) { return groups[key].length > 1; }).map(function (key) { return groups[key]; });
  }

  function isDuplicate(row, groups) {
    if ((row.duplicate_attempts || 0) > 0) return true;
    return groups.some(function (group) { return group.indexOf(row) !== -1; });
  }

  function count(rows, field, value) {
    return rows.filter(function (row) { return row[field] === value; }).length;
  }

  function stats(rows, now) {
    var groups = duplicateGroups(rows);
    return {
      total: rows.length,
      new7: newSince(rows, 7, now).length,
      new30: newSince(rows, 30, now).length,
      ios: count(rows, 'platform', 'ios'),
      android: count(rows, 'platform', 'android'),
      other: count(rows, 'platform', 'other'),
      invited: rows.filter(function (row) { return row.status === 'invited' || row.status === 'active'; }).length,
      installed: count(rows, 'install_status', 'installed'),
      feedbackReceived: count(rows, 'feedback_status', 'received'),
      reviewLeft: count(rows, 'review_status', 'left'),
      duplicateGroups: groups.length,
      repeatedSubmissions: rows.filter(function (row) { return (row.duplicate_attempts || 0) > 0; }).length,
    };
  }

  /** Registrations per day for the last `days` days, oldest first: [{date:'YYYY-MM-DD', n}]. Uses UTC days. */
  function trend(rows, days, now) {
    var end = new Date(now == null ? Date.now() : now);
    var out = [];
    var index = {};
    for (var i = days - 1; i >= 0; i--) {
      var date = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - i)).toISOString().slice(0, 10);
      index[date] = out.length;
      out.push({ date: date, n: 0 });
    }
    rows.forEach(function (row) {
      var day = new Date(row.created_at).toISOString().slice(0, 10);
      if (index[day] !== undefined) out[index[day]].n += 1;
    });
    return out;
  }

  /** filters: {q, platform, status, install, feedback, review, duplicates} where '' / undefined = no filter. */
  function filterRows(rows, filters) {
    var f = filters || {};
    var q = str(f.q).trim().toLowerCase();
    var groups = f.duplicates ? duplicateGroups(rows) : [];
    return rows.filter(function (row) {
      if (f.platform && row.platform !== f.platform) return false;
      if (f.status && row.status !== f.status) return false;
      if (f.install && row.install_status !== f.install) return false;
      if (f.feedback && row.feedback_status !== f.feedback) return false;
      if (f.review && row.review_status !== f.review) return false;
      if (f.duplicates && !isDuplicate(row, groups)) return false;
      if (f.email && !emailMatches(row, f.email, f.emailIndex || {})) return false;
      if (q) {
        var hay = [row.name, row.email, row.current_app, row.goal, row.note, row.admin_notes, (row.features || []).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  var CSV_COLUMNS = ['id', 'created_at', 'name', 'email', 'platform', 'language', 'source', 'features', 'current_app', 'goal', 'note',
    'status', 'install_status', 'feedback_status', 'review_status', 'duplicate_attempts', 'admin_notes',
    'confirmation_sent_at', 'invited_at', 'unsubscribed_at', 'email_status'];

  /** A spreadsheet would run a cell that starts with = + - @ as a formula: prefix those with an apostrophe. */
  function csvCell(value) {
    var text = Array.isArray(value) ? value.join('; ') : str(value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function toCsv(rows) {
    var lines = [CSV_COLUMNS.join(',')];
    rows.forEach(function (row) { lines.push(CSV_COLUMNS.map(function (column) { return csvCell(row[column]); }).join(',')); });
    return lines.join('\r\n') + '\r\n';
  }

  /** Accepts a JSON array, or one registration per line as "email, name" for a quick paste. Returns {rows, error}. */
  function parseImport(text) {
    var trimmed = str(text).trim();
    if (!trimmed) return { rows: [], error: 'empty' };
    if (trimmed.charAt(0) === '[' || trimmed.charAt(0) === '{') {
      try {
        var data = JSON.parse(trimmed);
        return { rows: Array.isArray(data) ? data : [data], error: null };
      } catch (e) { return { rows: [], error: 'json' }; }
    }
    var rows = trimmed.split(/\r?\n/).filter(Boolean).map(function (line) {
      var parts = line.split(',');
      return { email: str(parts[0]).trim(), name: str(parts.slice(1).join(',')).trim() };
    });
    return { rows: rows, error: null };
  }


  var FS_LABELS = { 'first name': 'name', 'email': 'email', 'phone': 'platform', 'features': 'features', 'current app': 'current_app',
    'wants help with': 'goal', 'language': 'language', 'source': 'source', 'consent': 'consent' };
  var FS_LINE = /^\s*(first name|email|phone|features|current app|wants help with|language|source|consent)\s*(?:[:\t]|\s{2,}|$)\s*(.*)$/i;

  /** Reads one or several pasted FormSubmit "table" emails (First name / Email / Phone / Features / Current app / Wants help with / Language ...).
   *  A "Date:" header line, when present, is used as the original registration time; otherwise `fallbackDate` (ISO string or '') is used.
   *  Returns {rows, warnings}; nothing is sent anywhere here. */
  function parseFormSubmit(text, fallbackDate) {
    var rows = [], warnings = [], current = null, field = null, pendingDate = null;
    function finish() {
      if (!current) return;
      if (!current.email) warnings.push('A registration for "' + (current.name || '?') + '" has no email address and was skipped.');
      else rows.push(current);
      current = null; field = null;
    }
    str(text).split(/\r?\n/).forEach(function (line) {
      var d = /^\s*date\s*:\s*(.+)$/i.exec(line);
      if (d && !isNaN(Date.parse(d[1]))) { pendingDate = new Date(Date.parse(d[1])).toISOString(); return; }
      var m = FS_LINE.exec(line);
      if (m) {
        var key = FS_LABELS[m[1].toLowerCase()];
        if (key === 'name' && current && current.name !== undefined) finish();
        if (!current) { current = { created_at: pendingDate || fallbackDate || undefined }; pendingDate = null; }
        field = key; current[key] = (current[key] ? current[key] + ' ' : '') + m[2].trim();
        return;
      }
      if (current && field && line.trim()) current[field] = (current[field] + ' ' + line.trim()).trim();
    });
    finish();
    rows = rows.map(function (r) {
      var phone = str(r.platform).toLowerCase();
      var features = str(r.features).split(/[,;]/).map(function (x) { return x.trim(); }).filter(function (x) { return x && x !== '-'; });
      var clean = function (v) { v = str(v).trim(); return v === '-' ? '' : v; };
      var out = {
        email: str(r.email).trim().toLowerCase(),
        name: clean(r.name),
        platform: /android/.test(phone) ? 'android' : /iphone|ios|apple/.test(phone) ? 'ios' : phone ? 'other' : 'ios',
        features: features,
        current_app: clean(r.current_app),
        goal: clean(r.goal),
        language: str(r.language).toLowerCase() === 'en' ? 'en' : 'nl',
      };
      if (r.created_at) out.created_at = r.created_at;
      return out;
    });
    rows.forEach(function (r) { if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(r.email)) warnings.push('"' + r.email + '" does not look like an email address.'); });
    return { rows: rows, warnings: warnings };
  }

  /* ---- Tester statuses: Registered, Invited, Installed, Testing, Feedback received (+ Declined). 'active' is the old name of Testing. ---- */
  var STATUS_OPTIONS = [['new', 'Registered'], ['invited', 'Invited'], ['installed', 'Installed'], ['testing', 'Testing'], ['feedback_received', 'Feedback received'], ['declined', 'Declined']];
  function statusKey(status) { return status === 'active' ? 'testing' : (status || 'new'); }
  function statusLabel(status) {
    var key = statusKey(status);
    for (var i = 0; i < STATUS_OPTIONS.length; i++) if (STATUS_OPTIONS[i][0] === key) return STATUS_OPTIONS[i][1];
    return key;
  }
  function statusCounts(rows) {
    var out = {};
    STATUS_OPTIONS.forEach(function (o) { out[o[0]] = 0; });
    rows.forEach(function (row) { var k = statusKey(row.status); out[k] = (out[k] || 0) + 1; });
    return out;
  }

  /* ---- E-mail delivery state per registration, built from the delivery log (beta_email_log). ---- */
  var RANK = { sent: 4, queued: 3, sending: 3, failed: 2, skipped: 1 };
  function kindState(entries) {
    var best = null;
    entries.forEach(function (e) { if (!best || (RANK[e.status] || 0) > (RANK[best.status] || 0)) best = e; });
    if (!best) return { status: 'none' };
    var status = best.status === 'sending' ? 'queued' : best.status;
    return { status: status, attempts: best.attempts, last_error: best.last_error || '', sent_at: best.sent_at || '', origin: best.origin };
  }
  /** Returns {registrationId: {confirmation:{status}, invitation:{status}, other:{status}, problems:n}}; status is none | queued | sent | failed | skipped. */
  function emailIndex(logRows) {
    var by = {};
    (logRows || []).forEach(function (e) {
      if (e.registration_id == null) return;
      var slot = by[e.registration_id] = by[e.registration_id] || { confirmation: [], invitation: [], other: [] };
      (e.kind === 'confirmation' ? slot.confirmation : e.kind === 'invitation' ? slot.invitation : e.kind === 'founder_notice' ? [] : slot.other).push(e);
    });
    var out = {};
    Object.keys(by).forEach(function (id) {
      var s = by[id];
      var all = s.confirmation.concat(s.invitation, s.other);
      out[id] = { confirmation: kindState(s.confirmation), invitation: kindState(s.invitation), other: kindState(s.other),
        problems: all.filter(function (e) { return e.status === 'failed'; }).length };
    });
    return out;
  }
  function emailMatches(row, filter, index) {
    var e = index[row.id] || { confirmation: { status: 'none' }, invitation: { status: 'none' }, problems: 0 };
    if (filter === 'conf_none') return e.confirmation.status === 'none';
    if (filter === 'conf_sent') return e.confirmation.status === 'sent';
    if (filter === 'inv_none') return e.invitation.status === 'none';
    if (filter === 'inv_sent') return e.invitation.status === 'sent';
    if (filter === 'failed') return e.confirmation.status === 'failed' || e.invitation.status === 'failed' || (e.other && e.other.status === 'failed');
    if (filter === 'unsub') return !!row.unsubscribed_at;
    return true;
  }
  /** Compact text for the e-mail status column, e.g. "Confirmation: sent · Invitation: not sent". */
  function emailSummary(row, index) {
    var e = index[row.id] || { confirmation: { status: 'none' }, invitation: { status: 'none' } };
    var word = { none: 'not sent', queued: 'queued', sent: 'sent', failed: 'FAILED', skipped: 'skipped' };
    return 'Confirmation: ' + word[e.confirmation.status] + ' · Invitation: ' + word[e.invitation.status] + (row.unsubscribed_at ? ' · unsubscribed' : '');
  }

  /* ---- CSV import ---- */
  /** Minimal RFC 4180 reader: quoted cells, doubled quotes, CRLF/LF, BOM; comma or semicolon (European spreadsheets). */
  function parseCsv(text) {
    var src = str(text).replace(/^﻿/, '');
    var firstLine = src.split(/\r?\n/)[0] || '';
    var delim = firstLine.indexOf(';') !== -1 && firstLine.indexOf(',') === -1 ? ';' : ',';
    var rows = [], row = [], cell = '', quoted = false;
    for (var i = 0; i < src.length; i++) {
      var ch = src.charAt(i);
      if (quoted) {
        if (ch === '"') { if (src.charAt(i + 1) === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src.charAt(i + 1) === '\n') i++; row.push(cell); cell = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
      else cell += ch;
    }
    row.push(cell); if (row.length > 1 || row[0] !== '') rows.push(row);
    return rows;
  }

  var HEADER_ALIASES = {
    email: 'email', 'e-mail': 'email', emailadres: 'email', 'e-mailadres': 'email', 'email address': 'email',
    name: 'name', 'first name': 'name', naam: 'name', voornaam: 'name',
    language: 'language', taal: 'language', platform: 'platform', phone: 'platform', telefoon: 'platform',
    features: 'features', 'current app': 'current_app', current_app: 'current_app', goal: 'goal', 'wants help with': 'goal', doel: 'goal',
    note: 'note', notitie: 'note', opmerking: 'note', status: 'status', created_at: 'created_at', registered: 'created_at', date: 'created_at', datum: 'created_at',
  };
  var STATUS_WORDS = { registered: 'new', new: 'new', invited: 'invited', installed: 'installed', testing: 'testing', active: 'testing', 'feedback received': 'feedback_received', feedback_received: 'feedback_received', declined: 'declined' };

  function looksLikeCsv(text) {
    var head = str(text).replace(/^﻿/, '').split(/\r?\n/)[0] || '';
    return parseCsv(head)[0] && parseCsv(head)[0].some(function (c) { return HEADER_ALIASES[c.trim().toLowerCase()] === 'email'; });
  }

  /** CSV with a header row -> rows for beta_admin_import. Invalid and repeated addresses are left out with a warning (one bad row never blocks the rest). */
  function csvToImportRows(text) {
    var table = parseCsv(text), warnings = [], rows = [], seen = {};
    if (!table.length) return { rows: [], warnings: ['The file is empty.'] };
    var map = table[0].map(function (h) { return HEADER_ALIASES[h.trim().toLowerCase()] || null; });
    if (map.indexOf('email') === -1) return { rows: [], warnings: ['No "email" column found in the first row.'] };
    for (var r = 1; r < table.length; r++) {
      var rec = {};
      table[r].forEach(function (value, c) {
        var key = map[c]; if (!key) return;
        var v = str(value).trim();
        if (/^'[=+\-@]/.test(v)) v = v.slice(1); // undo the apostrophe our own export adds against spreadsheet formulas
        rec[key] = v;
      });
      var email = str(rec.email).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email) || email.length > 254) { warnings.push('Row ' + (r + 1) + ': "' + email.slice(0, 40) + '" is not a valid email address and was left out.'); continue; }
      if (seen[email]) { warnings.push('Row ' + (r + 1) + ': ' + email + ' appears more than once in the file; only the first was kept.'); continue; }
      seen[email] = true;
      var out = { email: email, name: str(rec.name).slice(0, 80) };
      var lang = str(rec.language).toLowerCase(); out.language = lang === 'en' || lang === 'english' || lang === 'engels' ? 'en' : 'nl';
      var phone = str(rec.platform).toLowerCase(); out.platform = !phone || /iphone|ios|apple/.test(phone) ? 'ios' : /android/.test(phone) ? 'android' : 'other';
      if (rec.features) out.features = rec.features.split(/[;,]/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 12);
      if (rec.goal) out.goal = rec.goal; if (rec.note) out.note = rec.note;
      if (rec.current_app) out.current_app = rec.current_app;
      if (rec.status) {
        var st = STATUS_WORDS[rec.status.toLowerCase()];
        if (st) out.status = st; else warnings.push('Row ' + (r + 1) + ': unknown status "' + rec.status.slice(0, 30) + '"; imported as Registered.');
      }
      if (rec.created_at && !isNaN(Date.parse(rec.created_at))) out.created_at = new Date(Date.parse(rec.created_at)).toISOString();
      rows.push(out);
    }
    if (rows.length > 500) warnings.push('More than 500 rows: import them in batches of 500.');
    return { rows: rows, warnings: warnings };
  }

  /** Rows annotated for export: includes e-mail columns when a delivery index is given. */
  function exportRows(rows, index) {
    return rows.map(function (row) {
      var copy = {}; for (var k in row) copy[k] = row[k];
      if (index) copy.email_status = emailSummary(row, index);
      return copy;
    });
  }

  var api = { newSince: newSince, duplicateGroups: duplicateGroups, isDuplicate: isDuplicate, stats: stats, trend: trend, filterRows: filterRows,
    toCsv: toCsv, csvCell: csvCell, parseImport: parseImport, parseFormSubmit: parseFormSubmit, CSV_COLUMNS: CSV_COLUMNS,
    STATUS_OPTIONS: STATUS_OPTIONS, statusLabel: statusLabel, statusKey: statusKey, statusCounts: statusCounts, emailIndex: emailIndex, emailSummary: emailSummary,
    parseCsv: parseCsv, looksLikeCsv: looksLikeCsv, csvToImportRows: csvToImportRows, exportRows: exportRows };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FounderLogic = api;
})(typeof window !== 'undefined' ? window : this);
