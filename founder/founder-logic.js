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
      if (q) {
        var hay = [row.name, row.email, row.current_app, row.goal, row.note, row.admin_notes, (row.features || []).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  var CSV_COLUMNS = ['id', 'created_at', 'name', 'email', 'platform', 'language', 'source', 'features', 'current_app', 'goal', 'note',
    'status', 'install_status', 'feedback_status', 'review_status', 'duplicate_attempts', 'admin_notes'];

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

  var api = { newSince: newSince, duplicateGroups: duplicateGroups, isDuplicate: isDuplicate, stats: stats, trend: trend, filterRows: filterRows,
    toCsv: toCsv, csvCell: csvCell, parseImport: parseImport, parseFormSubmit: parseFormSubmit, CSV_COLUMNS: CSV_COLUMNS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FounderLogic = api;
})(typeof window !== 'undefined' ? window : this);
