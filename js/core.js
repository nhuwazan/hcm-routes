/* HCM Route Planner: pure routing logic (no DOM). Matrix D[i][j] = seconds from point i to j. */
var Core = (function () {
  function pathCost(D, start, seq, end) {
    var c = 0, prev = start;
    for (var i = 0; i < seq.length; i++) { c += D[prev][seq[i]]; prev = seq[i]; }
    return c + D[prev][end];
  }

  // exact search for small routes (8! = 40,320 orders at most)
  function exact(D, start, end, nodes) {
    var best = Infinity, bestSeq = nodes.slice(), used = [], seq = [];
    (function go(prev, cost) {
      if (cost >= best) return;
      if (seq.length === nodes.length) {
        var c = cost + D[prev][end];
        if (c < best) { best = c; bestSeq = seq.slice(); }
        return;
      }
      for (var i = 0; i < nodes.length; i++) {
        if (used[i]) continue;
        used[i] = true; seq.push(nodes[i]);
        go(nodes[i], cost + D[prev][nodes[i]]);
        seq.pop(); used[i] = false;
      }
    })(start, 0);
    return bestSeq;
  }

  // Order the given stops for a route that starts at `start` and must finish at `end` (home).
  function optimiseRoute(D, start, end, nodes) {
    if (nodes.length <= 1) return nodes.slice();
    if (nodes.length <= 8) return exact(D, start, end, nodes);
    // nearest neighbour seed
    var left = nodes.slice(), seq = [], cur = start;
    while (left.length) {
      var bi = 0;
      for (var i = 1; i < left.length; i++) if (D[cur][left[i]] < D[cur][left[bi]]) bi = i;
      cur = left.splice(bi, 1)[0]; seq.push(cur);
    }
    var best = pathCost(D, start, seq, end), improved = true, guard = 0;
    while (improved && guard++ < 200) {
      improved = false;
      // 2-opt (segment reversal; full recompute because the matrix can be asymmetric)
      for (var a = 0; a < seq.length - 1; a++) {
        for (var b = a + 1; b < seq.length; b++) {
          var cand = seq.slice(0, a).concat(seq.slice(a, b + 1).reverse(), seq.slice(b + 1));
          var c = pathCost(D, start, cand, end);
          if (c < best - 1e-9) { seq = cand; best = c; improved = true; }
        }
      }
      // or-opt: move a block of 1..3 stops elsewhere
      for (var len = 1; len <= 3; len++) {
        for (var s = 0; s + len <= seq.length; s++) {
          var block = seq.slice(s, s + len), rest = seq.slice(0, s).concat(seq.slice(s + len));
          for (var p = 0; p <= rest.length; p++) {
            if (p === s) continue;
            var cand2 = rest.slice(0, p).concat(block, rest.slice(p));
            var c2 = pathCost(D, start, cand2, end);
            if (c2 < best - 1e-9) { seq = cand2; best = c2; improved = true; }
          }
        }
      }
    }
    return seq;
  }

  function bestInsertion(D, r, node, svc) {
    var seq = r.seq, best = Infinity, pos = 0;
    for (var p = 0; p <= seq.length; p++) {
      var a = p === 0 ? r.start : seq[p - 1], b = p === seq.length ? r.end : seq[p];
      var d = D[a][node] + D[node][b] - D[a][b];
      if (d < best) { best = d; pos = p; }
    }
    return { cost: best + (svc || 0), pos: pos };
  }

  /*
   routes: [{start, end, seq:[pre-locked stops], cap}]  (cap = max stops, Infinity if none)
   free:   stop point indices to distribute
   Returns routes with seq filled and optimised. Uses regret-2 insertion, then optimises each
   route, then moves stops between drivers while that shortens the longest day or total time.
  */
  function planRoutes(D, routes, free, opts) {
    opts = opts || {};
    var svc = opts.serviceSec || 0;
    routes = routes.map(function (r) { return { start: r.start, end: r.end, seq: r.seq.slice(), cap: r.cap == null ? Infinity : r.cap }; });
    var pending = free.slice(), unassigned = [];
    while (pending.length) {
      var pick = -1, pickR = -1, pickPos = 0, pickRegret = -Infinity;
      for (var k = 0; k < pending.length; k++) {
        var opts2 = [];
        for (var r = 0; r < routes.length; r++) {
          if (routes[r].seq.length >= routes[r].cap) continue;
          var ins = bestInsertion(D, routes[r], pending[k], svc);
          opts2.push({ r: r, cost: ins.cost, pos: ins.pos });
        }
        if (!opts2.length) continue;
        opts2.sort(function (x, y) { return x.cost - y.cost; });
        var regret = opts2.length > 1 ? opts2[1].cost - opts2[0].cost : 1e12 - opts2[0].cost;
        if (regret > pickRegret) { pickRegret = regret; pick = k; pickR = opts2[0].r; pickPos = opts2[0].pos; }
      }
      if (pick < 0) { unassigned = pending; break; }
      routes[pickR].seq.splice(pickPos, 0, pending[pick]);
      pending.splice(pick, 1);
    }
    routes.forEach(function (r) { r.seq = optimiseRoute(D, r.start, r.end, r.seq); });

    // inter-route relocation: objective = longest day * balance + total
    var locked = opts.locked || {};
    var W = opts.balance == null ? 1 : opts.balance;
    var daySec = opts.daySec || 0; // working-day length: finishing later than this is heavily penalised
    function dur(r) { return pathCost(D, r.start, r.seq, r.end) + svc * r.seq.length; }
    function score() {
      var t = 0, m = 0;
      routes.forEach(function (r) { var d = dur(r); t += d; if (d > m) m = d; if (daySec && d > daySec) t += 5 * (d - daySec); });
      return t + W * m;
    }
    if (routes.length > 1) {
      var cur = score(), moved = true, it = 0;
      while (moved && it++ < 50) {
        moved = false;
        for (var a = 0; a < routes.length; a++) {
          for (var i = 0; i < routes[a].seq.length; i++) {
            var node = routes[a].seq[i];
            if (locked[node]) continue;
            for (var b = 0; b < routes.length; b++) {
              if (b === a || routes[b].seq.length >= routes[b].cap) continue;
              var sa = routes[a].seq, sb = routes[b].seq;
              var ins2 = bestInsertion(D, routes[b], node, svc);
              routes[a].seq = sa.slice(0, i).concat(sa.slice(i + 1));
              routes[b].seq = sb.slice(0, ins2.pos).concat([node], sb.slice(ins2.pos));
              var s = score();
              if (s < cur - 1) {
                routes[a].seq = optimiseRoute(D, routes[a].start, routes[a].end, routes[a].seq);
                routes[b].seq = optimiseRoute(D, routes[b].start, routes[b].end, routes[b].seq);
                cur = score(); moved = true; break;
              }
              routes[a].seq = sa; routes[b].seq = sb;
            }
            if (moved) break;
          }
          if (moved) break;
        }
      }
    }
    return { routes: routes, unassigned: unassigned };
  }

  // Simple CSV parser (quotes, commas, semicolons or tabs)
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    var first = text.split(/\r?\n/)[0] || '';
    var delim = (first.split('\t').length > first.split(',').length) ? '\t' :
      (first.split(';').length > first.split(',').length ? ';' : ',');
    var rows = [], row = [], f = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(f); rows.push(row); row = []; f = '';
      } else f += ch;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }

  // Turn rows (array of arrays) into stops. Finds REGO / address / driver / notes columns by header name.
  function rowsToStops(rows) {
    if (!rows.length) return { stops: [], warnings: ['The file is empty.'] };
    var h = rows[0].map(function (c) { return String(c).trim().toLowerCase(); });
    function find(words) {
      for (var i = 0; i < h.length; i++) for (var w = 0; w < words.length; w++) if (h[i].indexOf(words[w]) >= 0) return i;
      return -1;
    }
    var iR = find(['rego', 'registration', 'plate', 'vehicle']);
    var iA = find(['address', 'location', 'street', 'destination']);
    var iSub = find(['suburb', 'city', 'town']);
    var iPc = find(['postcode', 'post code', 'zip']);
    var iSt = find(['state']);
    var iD = find(['driver', 'inspector', 'assigned']);
    var iN = find(['note', 'comment', 'contact', 'phone', 'customer']);
    var iDt = find(['date']);
    var body = rows.slice(1), warnings = [];
    if (iR < 0 || iA < 0) {
      // no recognisable header: assume column 1 = REGO, column 2 = address
      iR = 0; iA = 1; iSub = iPc = iSt = iD = iN = iDt = -1; body = rows;
      var looksHeader = /rego|address|registration/i.test(rows[0].join(' '));
      if (looksHeader) body = rows.slice(1);
      warnings.push('No REGO/Address headings found, so column 1 was read as REGO and column 2 as address.');
    }
    var stops = [];
    body.forEach(function (r, n) {
      var g = function (i) { return i >= 0 && r[i] != null ? String(r[i]).trim() : ''; };
      var ca = cleanAddress([g(iA), g(iSub), g(iSt), g(iPc)].filter(Boolean).join(', ')), addr = ca.address;
      var rego = g(iR).toUpperCase();
      if (!rego && !addr) return;
      if (!addr) { warnings.push('Row ' + (n + 2) + ' (' + rego + ') has no address and was skipped.'); return; }
      var dt = parseDate(g(iDt));
      if (g(iDt) && !dt) warnings.push('Row ' + (n + 2) + ' (' + rego + ') has a date that could not be read: ' + g(iDt) + '. It was put on the selected day.');
      stops.push({ rego: rego || '(no rego)', address: addr, driverName: g(iD), notes: [ca.place, g(iN)].filter(Boolean).join(' · '), date: dt || '' });
    });
    return { stops: stops, warnings: warnings };
  }

  // Dates: 2026-12-15, 15/12/2026, 15/12/26, 15-12-2026 (Australian day-first)
  function parseDate(v) {
    v = String(v || '').trim(); if (!v) return '';
    var m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/), y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += 2000; }
    else return '';
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
  }

  // "At the repairer: Trent Smash Repairs, 18 Barker St, Lewisham" -> address "18 Barker St, Lewisham", place "At the repairer: Trent Smash Repairs"
  function cleanAddress(a) {
    a = String(a || '').replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').replace(/(, )+/g, ', ').replace(/^[, ]+|[, ]+$/g, '').trim();
    var place = '', m = a.match(/^(at (?:the )?[a-z' ]{2,30}?)\s*[:\-]\s*(.*)$/i);
    if (m) {
      place = m[1].trim(); place = place.charAt(0).toUpperCase() + place.slice(1); a = m[2];
      var parts = a.split(', ');
      // a business name before the street number, e.g. "Trent Smash Repairs, 18 Barker Street"
      while (parts.length > 2 && !/\d/.test(parts[0]) && /\d/.test(parts[1])) { place += ': ' + parts.shift(); }
      a = parts.join(', ');
    } else {
      var p2 = a.split(', ');
      if (p2.length > 2 && !/\d/.test(p2[0]) && /^\d/.test(p2[1])) { place = p2.shift(); a = p2.join(', '); }
    }
    return { address: a, place: place };
  }

  // Drivers sheet: Name, Mobile, Home address, Starts from, Max stops
  function rowsToDrivers(rows) {
    if (!rows.length) return [];
    var h = rows[0].map(function (c) { return String(c).trim().toLowerCase(); });
    function find(words) {
      for (var i = 0; i < h.length; i++) for (var w = 0; w < words.length; w++) if (h[i].indexOf(words[w]) >= 0) return i;
      return -1;
    }
    var iN = find(['name', 'driver']), iH = find(['home', 'address']), iP = find(['mobile', 'phone']),
      iS = find(['start']), iM = find(['max', 'limit']);
    if (iN < 0 || iH < 0) return [];
    var out = [];
    rows.slice(1).forEach(function (r) {
      var g = function (i) { return i >= 0 && r[i] != null ? String(r[i]).trim() : ''; };
      if (!g(iN) || !g(iH)) return;
      out.push({ name: g(iN), home: g(iH), phone: g(iP), startFrom: /depot/i.test(g(iS)) ? 'depot' : 'home',
        maxStops: /^\d+$/.test(g(iM)) ? g(iM) : '' });
    });
    return out;
  }

  // Google Maps navigation links, split so each link has at most `per` waypoints.
  function mapsLinks(points, per) {
    // points: [{lat,lng,label}] including origin first and destination last
    var out = [], i = 0;
    per = Math.max(1, per || 9);
    function ll(p) { return p.lat.toFixed(6) + ',' + p.lng.toFixed(6); }
    while (i < points.length - 1) {
      var j = Math.min(points.length - 1, i + per + 1);
      var wp = points.slice(i + 1, j).map(ll).join('|');
      var u = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + encodeURIComponent(ll(points[i])) +
        '&destination=' + encodeURIComponent(ll(points[j])) + (wp ? '&waypoints=' + encodeURIComponent(wp) : '');
      out.push({ url: u, from: points[i].label, to: points[j].label, count: j - i });
      i = j;
    }
    return out;
  }

  function encodeShare(obj) {
    var s = unescape(encodeURIComponent(JSON.stringify(obj)));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeShare(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    return JSON.parse(decodeURIComponent(escape(atob(str))));
  }

  return { pathCost: pathCost, optimiseRoute: optimiseRoute, planRoutes: planRoutes, parseCSV: parseCSV,
    rowsToStops: rowsToStops, rowsToDrivers: rowsToDrivers, cleanAddress: cleanAddress, parseDate: parseDate, mapsLinks: mapsLinks, encodeShare: encodeShare, decodeShare: decodeShare };
})();
if (typeof module !== 'undefined') module.exports = Core;
