/* Business admin: drivers, stops, planning, sending, live progress, reports, settings. */
{
let me = null, support = null, biz = null, feat = {}, drivers = [], stops = [], routes = [], week = {}, catalogue = [];
let tab = 'stops', curDay = todayStr(), map = null, lines = {}, refreshTimer = null, repPeriod = 'week';
const set = () => HCM.settings;
const driverById = id => drivers.find(d => d.id === id);
const driverColor = d => COLORS[Math.max(0, drivers.indexOf(d)) % COLORS.length];
const fail = (e, what) => { console.error(e); toast((what ? what + ': ' : '') + (e.message || e), 6000); };
const must = r => { if (r.error) throw r.error; return r.data; };

/* ---------- support view (Command Centre only) ---------- */
const VIEW_ONLY = 'View only. Turn on "Allow changes" in the blue bar to change anything.';
function supportBar() {
  const b = document.createElement('div'); b.className = 'support-bar'; b.id = 'supportBar';
  b.innerHTML = '<span>Support view: <b>' + esc(biz.name) + '</b>' + (biz.status !== 'active' ? ' (' + esc(biz.status) + ')' : '') +
    '. You see exactly what they see.</span><label class="sw"><input type="checkbox" id="svEdit"' + (support.edit ? ' checked' : '') +
    '> Allow changes</label><a class="btn sm" href="command.html">Back to Command Centre</a>';
  document.body.prepend(b);
  b.querySelector('#svEdit').onchange = e => {
    if (e.target.checked && !confirm('Changes you make here are saved to ' + biz.name + "'s real data. Continue?")) { e.target.checked = false; return; }
    support.edit = e.target.checked; toast(support.edit ? 'Changes allowed. Edits are saved to their data.' : 'Back to view only.');
  };
  // block every write while in view only
  const from = sb.from.bind(sb);
  const blocked = () => { const r = Promise.resolve({ data: null, error: { message: VIEW_ONLY } }); const p = new Proxy({}, { get: (t, k) => k === 'then' ? r.then.bind(r) : () => p }); return p; };
  sb.from = name => { const t = from(name); if (support.edit) return t;
    return new Proxy(t, { get: (o, k) => ['insert', 'update', 'delete', 'upsert'].includes(k) ? blocked : (typeof o[k] === 'function' ? o[k].bind(o) : o[k]) }); };
}

/* ---------- "What's new" announcements from the Command Centre ---------- */
const SEEN = 'hcm-news-seen';
async function showNews() {
  let seen = []; try { seen = JSON.parse(localStorage.getItem(SEEN)) || []; } catch (e) {}
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  let items = must(await sb.from('announcements').select('id, title, body, audience, created_at').eq('active', true).gte('created_at', since).order('created_at', { ascending: false }));
  items = items.filter(a => !a.audience || a.audience.includes(biz.id));
  if (!support) items = items.filter(a => !seen.includes(a.id));
  if (!items.length) return;
  const box = document.createElement('div'); box.className = 'news'; box.id = 'news'; box.setAttribute('role', 'status');
  box.innerHTML = '<div class="news-in"><span class="news-tag">What\'s new</span><div class="news-list">' + items.map(a =>
    '<div><b>' + esc(a.title) + '</b>' + (a.body ? '<div>' + esc(a.body) + '</div>' : '') + '<div class="muted" style="font-size:12px">' + esc(shortDate(a.created_at.slice(0, 10))) + '</div></div>').join('') +
    '</div><button class="sm" id="newsOk">' + (support ? 'Hide' : 'Got it') + '</button></div>';
  document.querySelector('main.shell').before(box);
  box.querySelector('#newsOk').onclick = () => {
    if (!support) try { localStorage.setItem(SEEN, JSON.stringify(seen.concat(items.map(a => a.id)).slice(-200))); } catch (e) {}
    box.remove();
  };
}

/* ---------- loading ---------- */
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace('index.html'); return; }
  me = session.user;
  const prof = must(await sb.from('profiles').select('role, business_id, full_name').eq('user_id', me.id).maybeSingle());
  const q = new URLSearchParams(location.search);
  if (prof && prof.role === 'creator' && q.get('as')) {
    // Support view: the Command Centre opens a business's admin as they see it
    support = { edit: q.get('edit') === '1' };
    biz = must(await sb.from('businesses').select('*').eq('id', q.get('as')).maybeSingle());
    if (!biz) { $('#panel').innerHTML = '<p class="warn">Business not found.</p>'; return; }
    supportBar();
  } else {
    if (!prof || !prof.business_id) { location.replace('index.html'); return; }
    biz = must(await sb.from('businesses').select('*').eq('id', prof.business_id).maybeSingle());
    if (!biz || biz.status !== 'active') { location.replace('index.html'); return; }
  }
  catalogue = must(await sb.from('features').select('*').order('sort'));
  feat = features(biz, catalogue);
  HCM.settings = Object.assign({}, DEFAULT_SETTINGS, biz.settings);
  if (!feat.google_maps) HCM.settings.provider = 'free';
  applyBrand(biz.branding); applyTerms(biz.branding && biz.branding.terms);
  $('#bizname').textContent = biz.name;
  $('#who').textContent = support ? 'Support view' : me.email;
  document.querySelector('[data-tab=reports]').hidden = !feat.reports;
  showNews().catch(e => console.warn('news', e));
  await loadDrivers();
  bind();
  map = makeMap($('#map'));
  await loadDay();
  setTab(drivers.length ? 'stops' : 'drivers');
}
async function loadDrivers() {
  drivers = must(await sb.from('drivers').select('*').eq('business_id', biz.id).order('created_at'));
  const h = drivers.find(d => d.home_lat != null); HCM.bias = h ? [h.home_lat, h.home_lng] : null;
}
function weekDays() {
  const d = new Date(curDay + 'T12:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return [...Array(7)].map((_, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return ymd(x); });
}
async function loadDay() {
  const ds = weekDays();
  const [s, r, w, wr] = await Promise.all([
    sb.from('stops').select('*').eq('business_id', biz.id).eq('day', curDay).order('created_at'),
    sb.from('routes').select('*').eq('business_id', biz.id).eq('day', curDay),
    sb.from('stops').select('day, status').eq('business_id', biz.id).gte('day', ds[0]).lte('day', ds[6]),
    sb.from('routes').select('day').eq('business_id', biz.id).gte('day', ds[0]).lte('day', ds[6])]);
  stops = must(s); routes = must(r);
  week = {}; ds.forEach(k => week[k] = { n: 0, done: 0, planned: false });
  must(w).forEach(x => { const o = week[x.day]; if (o) { o.n++; if (x.status === 'cancelled') { o.n--; } else if (x.status === 'done') o.done++; } });
  must(wr).forEach(x => { if (week[x.day]) week[x.day].planned = true; });
}
async function changeDay(k) { curDay = k; $('#day').value = k; await loadDay(); render(); }

/* ---------- rendering ---------- */
function setTab(t) {
  tab = t;
  document.querySelectorAll('nav.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  clearInterval(refreshTimer);
  if (t === 'routes' && feat.live_progress) refreshTimer = setInterval(async () => { if (document.hidden) return; await loadDay(); if (tab === 'routes') render(); }, 30000);
  render();
}
function render() {
  const p = $('#panel');
  if (tab === 'stops') p.innerHTML = viewStops();
  else if (tab === 'drivers') p.innerHTML = viewDrivers();
  else if (tab === 'routes') p.innerHTML = viewRoutes();
  else if (tab === 'reports') { p.innerHTML = '<p class="muted">Loading report…</p>'; viewReports().then(h => { if (tab === 'reports') p.innerHTML = h; }); }
  else { p.innerHTML = viewSettings(); attachAuto($('#sDepot')); }
  drawMap();
}
function weekStrip() {
  if (!feat.week_planning) return '';
  return '<div class="week" role="group" aria-label="This week">' + weekDays().map(k => { const o = week[k] || { n: 0 };
    return '<button class="sm' + (k === curDay ? ' pri' : '') + '" data-day="' + k + '"><span>' + esc(new Date(k + 'T12:00').toLocaleDateString('en-AU', { weekday: 'short' })) + ' ' + (+k.slice(8)) + '</span><small>' + (o.n ? o.n + (o.planned ? ' ✓' : '') : '–') + '</small></button>'; }).join('') + '</div>';
}
function viewStops() {
  const opts = '<option value="">Auto</option>' + drivers.map(x => '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>').join('');
  const rows = stops.map((s, i) => '<tr><td><span class="rego">' + esc(s.rego) + '</span>' + (s.status === 'done' ? ' <span class="ok muted">✓</span>' : s.status === 'cancelled' ? ' <span class="chip suspended">Cancelled</span>' : '') + '</td><td' + (s.status === 'cancelled' ? ' style="text-decoration:line-through;opacity:.6"' : '') + '>' + esc(s.address) +
    (s.notes ? '<div class="muted">' + esc(s.notes) + '</div>' : '') + (s.lat == null && routes.length ? '<div class="warn muted">Address not found. Tap Edit and pick it from the suggestions.</div>' : '') +
    '</td><td><select data-assign="' + i + '" aria-label="Driver for ' + esc(s.rego) + '">' + opts.replace('value="' + esc(s.pinned_driver_id || '') + '"', 'value="' + esc(s.pinned_driver_id || '') + '" selected') + '</select></td>' +
    '<td class="row" style="flex-wrap:nowrap"><button class="sm" data-editstop="' + i + '">Edit</button>' + (s.status === 'cancelled' ? '<button class="sm" data-restore="' + i + '">Restore</button>' : '') + (routes.length && s.driver_id && s.status === 'pending' ? '<button class="sm" data-cancelstop="' + i + '">Cancel</button>' : '<button class="sm" data-delstop="' + i + '" aria-label="Remove">✕</button>') + '</td></tr>').join('');
  return weekStrip() + '<h2>Stops for ' + esc(longDate(curDay)) + '</h2>' +
    (drivers.length ? '' : '<div class="card"><h3>Next: add your drivers</h3><p class="muted">Routes are planned from each driver\'s home address. Add them one by one or from the Drivers sheet of the Excel template.</p><button class="pri" id="goDrivers">Add drivers</button></div>') +
    '<div class="card"><div class="row"><button class="pri" id="importBtn">Import Excel or CSV</button><button id="addStop">Add stop</button></div>' +
    '<p class="muted">Use the Excel template: Stops sheet (Date, REGO, Address, Suburb, State, Postcode, Driver, Notes) and an optional Drivers sheet. <a href="#" id="tplBtn">Download a CSV template</a>.</p></div>' +
    (stops.length ? '<div class="card"><div class="row between"><b>' + stops.length + (stops.length === 1 ? ' stop' : ' stops') + '</b><button class="sm" id="clearStops">Clear day</button></div>' +
      '<div style="overflow-x:auto"><table><thead><tr><th>REGO</th><th>Address</th><th>Driver</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>' +
      '<button class="pri" id="planBtn" style="width:100%"' + (drivers.length ? '' : ' disabled') + '>Assign drivers and optimise routes</button><p class="muted" id="planStatus"></p>'
      : '<p class="muted">No stops yet for this day.</p>') +
    (feat.week_planning ? '<button id="planWeek" style="width:100%"' + (drivers.length ? '' : ' disabled') + '>Plan whole week</button><p class="muted">Plans every day of this week that has stops.</p>' : '');
}
function viewDrivers() {
  const list = drivers.map((d, i) => '<div class="card"><div class="row between"><div class="row"><span class="dot" style="background:' + driverColor(d) + '"></span><h3>' + esc(d.name) + '</h3>' +
    (d.active ? '' : '<span class="chip">Off</span>') + (d.link_enabled ? '' : '<span class="chip suspended">Link off</span>') + '</div><div class="row"><button class="sm" data-editdrv="' + i + '">Edit</button><button class="sm" data-deldrv="' + i + '" aria-label="Remove">✕</button></div></div>' +
    '<div class="muted">Home: ' + esc(d.home_address || 'not set') + (d.home_lat == null ? ' <span class="warn">(not found)</span>' : '') + '</div>' +
    '<div class="muted">Starts from ' + (d.start_from === 'depot' ? 'the depot' : 'home') + ', finishes at home' + (d.max_stops ? ' · max ' + esc(d.max_stops) + ' stops' : '') + (d.phone ? ' · ' + esc(d.phone) : '') + '</div>' +
    '<div class="row" style="margin-top:8px"><a class="btn sm" target="_blank" rel="noopener" href="' + esc(driverUrl(d)) + '&preview=1&d=' + curDay + '">Preview their view</a><button class="sm" data-copylink="' + i + '">Copy driver link</button><button class="sm" data-togglelink="' + i + '">' + (d.link_enabled ? 'Turn link off' : 'Turn link on') + '</button><button class="sm" data-newlink="' + i + '">New link</button></div></div>').join('');
  return '<h2>Drivers</h2><p class="muted">Each driver has a personal link that always opens that day\'s route. No password needed. Turn a link off or make a new one at any time.</p>' + list +
    '<div class="row"><button class="pri" id="addDrv">Add driver</button><button id="importBtn">Import from Excel</button></div>';
}
function routeData(r) {
  const d = driverById(r.driver_id);
  let list = stops.filter(s => s.driver_id === r.driver_id).sort((a, b) => (a.seq || 0) - (b.seq || 0));
  if (r.driver_order && r.driver_order.length) { const o = r.driver_order; list.sort((a, b) => (o.indexOf(a.id) + 1 || 999) - (o.indexOf(b.id) + 1 || 999)); }
  const done = list.filter(s => s.status === 'done');
  return { r, d, stops: list, done, start: r.start_point, home: r.home_point, finish: r.finish_min, drive: (r.legs || []).reduce((a, b) => a + b, 0), km: +r.km || 0 };
}
function viewRoutes() {
  if (!routes.length) return weekStrip() + '<h2>Routes for ' + esc(shortDate(curDay)) + '</h2><p class="muted">No routes yet. Go to Stops and press “Assign drivers and optimise routes”.</p>';
  const end = toMins(set().endTime), all = routes.map(routeData).filter(x => x.d);
  const tot = all.reduce((a, x) => a + x.stops.length, 0), dn = all.reduce((a, x) => a + x.done.length, 0);
  let html = weekStrip() + '<div class="row between"><h2>Routes for ' + esc(shortDate(curDay)) + '</h2>' + (feat.live_progress ? '<button class="sm" id="refresh">Refresh</button>' : '') + '</div>' +
    (feat.live_progress ? '<div class="card"><div class="row between"><b>' + dn + ' of ' + tot + ' inspections done</b>' + (tot && dn === tot ? '<span class="chip active">All done</span>' : '') + '</div><div class="progress" style="margin-top:8px"><i style="width:' + (tot ? 100 * dn / tot : 0) + '%"></i></div><p class="muted" style="margin:6px 0 0">Updates every 30 seconds while this page is open.</p></div>' : '');
  const un = stops.filter(s => !s.driver_id);
  if (un.length) html += '<div class="card warn">' + un.length + ' stops are not assigned (driver limits or address not found).</div>';
  all.forEach((x, ri) => {
    const col = driverColor(x.d), last = x.done.map(s => s.done_at).sort().pop();
    html += '<div class="card"><div class="row between"><div class="row"><span class="dot" style="background:' + col + '"></span><h3>' + esc(x.d.name) + '</h3></div><span class="chip' + (x.stops.length && x.done.length === x.stops.length ? ' active' : '') + '">' + x.done.length + ' / ' + x.stops.length + ' done</span></div>' +
      '<div class="stat"><div><b>' + fmtDur(x.drive) + '</b><span class="muted">driving</span></div><div><b>' + x.km.toFixed(0) + ' km</b><span class="muted">distance</span></div><div><b class="' + (x.finish > end ? 'warn' : '') + '">' + fmtTime(x.finish) + '</b><span class="muted">home by</span></div></div>' +
      (last ? '<p class="muted" style="margin:0">Last completed ' + esc(new Date(last).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })) + (x.r.driver_order ? ' · driver changed the order' : '') + '</p>' : '') +
      (x.r.sent_at ? '<p class="muted" style="margin:0">Sent ' + esc(new Date(x.r.sent_at).toLocaleString('en-AU', { weekday: 'short', hour: 'numeric', minute: '2-digit' })) + '</p>' : '') +
      '<ol class="stops"><li><span class="num" style="background:var(--brand-dark)">S</span><div>Start: ' + esc(x.start.a) + '</div><span class="muted">' + fmtTime(toMins(set().startTime)) + '</span></li>' +
      x.stops.map((s, i) => '<li' + (s.status === 'done' ? ' style="opacity:.6"' : '') + '><span class="num" style="background:' + (s.status === 'done' ? 'var(--ok)' : col) + '">' + (s.status === 'done' ? '✓' : i + 1) + '</span><div><span class="rego">' + esc(s.rego) + '</span> ' + esc(s.address) + (s.notes ? '<div class="muted">' + esc(s.notes) + '</div>' : '') + '</div><span class="muted">' +
        (s.status === 'done' && s.done_at ? 'Done ' + esc(new Date(s.done_at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })) : fmtTime(s.eta_min)) + '</span></li>').join('') +
      '<li><span class="num" style="background:var(--brand-dark)">H</span><div>Home: ' + esc(x.home.a) + '</div><span class="muted">' + fmtTime(x.finish) + '</span></li></ol>' +
      (x.stops.length ? '<div class="row" style="margin-top:10px"><button class="sm pri" data-send="' + ri + '">Send to driver</button>' + navLinks(x).map((l, i, a) => '<a class="btn sm" target="_blank" rel="noopener" href="' + esc(l.url) + '">Google Maps' + (a.length > 1 ? ' ' + (i + 1) : '') + '</a>').join('') + '</div>' : '') + '</div>';
  });
  return html + '<div class="row"><button id="exportPlan">Download day as CSV</button></div>';
}
function navLinks(x) {
  const P = p => ({ lat: p[0], lng: p[1] });
  return Core.mapsLinks([Object.assign(P(x.start.p), { label: 'Start' })].concat(x.stops.filter(s => s.lat != null).map(s => ({ lat: s.lat, lng: s.lng, label: s.rego })), [Object.assign(P(x.home.p), { label: 'Home' })]), +set().perLink || 9);
}
function periodRange(kind) {
  const d = new Date(curDay + 'T12:00'), y = d.getFullYear(), m = d.getMonth();
  if (kind === 'day') return [curDay, curDay, longDate(curDay)];
  if (kind === 'week') { const w = weekDays(); return [w[0], w[6], 'Week of ' + shortDate(w[0])]; }
  if (kind === 'month') return [ymd(new Date(y, m, 1)), ymd(new Date(y, m + 1, 0)), d.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })];
  return [y + '-01-01', y + '-12-31', String(y)];
}
async function reportData() {
  const [a, b] = periodRange(repPeriod);
  const [rs, ss] = await Promise.all([sb.from('routes').select('day, driver_id, km, legs, finish_min').eq('business_id', biz.id).gte('day', a).lte('day', b),
    sb.from('stops').select('day, driver_id, status').eq('business_id', biz.id).gte('day', a).lte('day', b)]);
  return { routes: must(rs), stops: must(ss) };
}
async function viewReports() {
  const [, , label] = periodRange(repPeriod);
  let data; try { data = await reportData(); } catch (e) { return '<p class="warn">' + esc(e.message) + '</p>'; }
  const per = {}, days = new Set();
  data.routes.forEach(r => { const d = driverById(r.driver_id); if (!d) return; days.add(r.day);
    const o = per[r.driver_id] = per[r.driver_id] || { d, stops: 0, done: 0, km: 0, drive: 0, days: 0, work: 0 };
    o.km += +r.km || 0; o.drive += (r.legs || []).reduce((x, y) => x + y, 0); o.days++; if (r.finish_min) o.work += (r.finish_min - toMins(set().startTime)) * 60; });
  data.stops.forEach(s => { const o = per[s.driver_id]; if (!o) return; o.stops++; if (s.status === 'done') o.done++; });
  const rows = Object.values(per).sort((x, y) => y.stops - x.stops), T = rows.reduce((a, r) => ({ stops: a.stops + r.stops, done: a.done + r.done, km: a.km + r.km, drive: a.drive + r.drive }), { stops: 0, done: 0, km: 0, drive: 0 });
  const max = Math.max(1, ...rows.map(r => r.stops));
  return '<h2>Reports</h2><div class="row" role="group" aria-label="Period">' + ['day', 'week', 'month', 'year'].map(k => '<button class="sm' + (k === repPeriod ? ' pri' : '') + '" data-period="' + k + '">' + k[0].toUpperCase() + k.slice(1) + '</button>').join('') + '</div>' +
    '<p class="muted">' + esc(label) + '. Change the date at the top to move periods.</p>' +
    '<div class="card"><div class="stat"><div><b>' + T.stops + '</b><span class="muted">planned</span></div><div><b>' + T.done + '</b><span class="muted">completed</span></div><div><b>' + days.size + '</b><span class="muted">days</span></div><div><b>' + T.km.toFixed(0) + ' km</b><span class="muted">driving</span></div><div><b>' + fmtDur(T.drive) + '</b><span class="muted">drive time</span></div></div></div>' +
    (rows.length ? '<div class="card"><h3>By driver</h3>' + rows.map(r => '<div style="margin:10px 0"><div class="row between"><span class="row"><span class="dot" style="background:' + driverColor(r.d) + '"></span>' + esc(r.d.name) + '</span><span class="muted">' + r.done + ' of ' + r.stops + ' done · ' + r.days + (r.days === 1 ? ' day' : ' days') + ' · ' + r.km.toFixed(0) + ' km · ' + fmtDur(r.drive) + ' driving</span></div>' +
      '<div class="progress"><i style="width:' + (100 * r.stops / max) + '%;background:' + driverColor(r.d) + '"></i></div></div>').join('') + '</div><button id="exportReport">Download report as CSV</button>' : '<p class="muted">No planned routes in this period.</p>');
}
function viewSettings() {
  const s = set();
  return '<h2>Settings</h2><div class="card"><h3>Business</h3><label for="bName">Business name</label><input id="bName" value="' + esc(biz.name) + '">' +
    '<label for="bPhone">Phone</label><input id="bPhone" type="tel" value="' + esc(biz.phone || '') + '"></div>' +
    '<div class="card"><h3>Start and finish of day</h3><div class="row"><div class="grow"><label for="sStart">Day starts</label><input type="time" id="sStart" value="' + esc(s.startTime) + '"></div><div class="grow"><label for="sEnd">Drivers home by</label><input type="time" id="sEnd" value="' + esc(s.endTime) + '"></div></div>' +
    '<label for="sDepot">Depot address (for drivers who start at the depot)</label><input id="sDepot" value="' + esc(s.depot ? s.depot.address : '') + '" placeholder="Start typing, then pick from the list">' +
    '<p class="muted">Each driver\'s day starts at home or at the depot (set per driver) and always finishes at their home.</p>' +
    '<label for="sSvc">Minutes per inspection</label><input type="number" min="0" id="sSvc" value="' + esc(s.serviceMin) + '">' +
    '<label for="sBal">Spread work between drivers</label><select id="sBal"><option value="0"' + (+s.balance === 0 ? ' selected' : '') + '>No, least total driving</option><option value="1"' + (+s.balance === 1 ? ' selected' : '') + '>Somewhat</option><option value="3"' + (+s.balance === 3 ? ' selected' : '') + '>Strongly</option></select></div>' +
    '<div class="card"><h3>Addresses and maps</h3><label for="sCountry">Country code</label><input id="sCountry" value="' + esc(s.country) + '">' +
    '<label for="sRegion">Add to every address (optional, e.g. “NSW”)</label><input id="sRegion" value="' + esc(s.region) + '">' +
    '<label for="sPer">Stops per Google Maps link</label><select id="sPer">' + [3, 9].map(v => '<option' + (+s.perLink === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>' +
    (feat.google_maps ? '<label for="sProv">Map service</label><select id="sProv"><option value="free"' + (s.provider !== 'google' ? ' selected' : '') + '>Free (OpenStreetMap)</option><option value="google"' + (s.provider === 'google' ? ' selected' : '') + '>Google Maps</option></select><label for="sKey">Google Maps API key</label><input id="sKey" value="' + esc(s.gkey || '') + '" autocomplete="off">' : '') + '</div>' +
    '<button class="pri" id="saveSettings">Save settings</button> <button id="signOut">Sign out</button>';
}
async function drawMap() {
  if (!map) return;
  await map.ready; map.clear();
  drivers.forEach(d => { if (d.home_lat != null) map.marker({ lat: d.home_lat, lng: d.home_lng }, driverColor(d), 'H', '<b>' + esc(d.name) + '</b><br>Home', true); });
  const dep = set().depot; if (dep && dep.lat != null) map.marker(dep, '#163f6d', 'D', 'Depot', true);
  const placed = new Set();
  routes.forEach(r => { const x = routeData(r); if (!x.d) return; const col = driverColor(x.d);
    x.stops.forEach((s, i) => { placed.add(s.id); if (s.lat != null) map.marker(s, s.status === 'done' ? '#18794e' : col, s.status === 'done' ? '✓' : i + 1, '<b>' + esc(s.rego) + '</b><br>' + esc(s.address) + '<br>' + esc(x.d.name)); });
    const key = r.driver_id + ':' + x.stops.map(s => s.id).join(',');
    const pts = [x.start.p].concat(x.stops.filter(s => s.lat != null).map(s => [s.lat, s.lng]), [x.home.p]);
    map.line(lines[key] || pts, col, !lines[key]); });
  stops.forEach(s => { if (!placed.has(s.id) && s.lat != null) map.marker(s, '#8a9ba3', '•', '<b>' + esc(s.rego) + '</b><br>' + esc(s.address)); });
  map.fit();
}

/* ---------- editing ---------- */
async function geoDriver(d, input) {
  if (input && input.dataset.pick && input.dataset.pick === input.value.trim() && input.dataset.lat) { d.home_lat = +input.dataset.lat; d.home_lng = +input.dataset.lng; return true; }
  if (!d.home_address) { d.home_lat = d.home_lng = null; return false; }
  const g = await geocode(d.home_address); d.home_lat = g ? g.lat : null; d.home_lng = g ? g.lng : null; return !!g;
}
function editDriver(i) {
  const d = i == null ? { name: '', phone: '', home_address: '', start_from: 'home', max_stops: null, active: true } : Object.assign({}, drivers[i]);
  modal('<h2>' + (i == null ? 'Add driver' : 'Edit driver') + '</h2><label for="dName">Name</label><input id="dName" value="' + esc(d.name) + '">' +
    '<label for="dPhone">Mobile (for sending routes by text)</label><input id="dPhone" type="tel" value="' + esc(d.phone) + '">' +
    '<label for="dHome">Home address</label><input id="dHome" value="' + esc(d.home_address) + '" placeholder="Start typing, then pick from the list">' +
    '<label for="dStart">Starts the day from</label><select id="dStart"><option value="home">Home</option><option value="depot"' + (d.start_from === 'depot' ? ' selected' : '') + '>Depot</option></select>' +
    '<label for="dMax">Most stops per day (optional)</label><input id="dMax" type="number" min="1" value="' + esc(d.max_stops || '') + '">' +
    '<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="dActive"' + (d.active ? ' checked' : '') + '> Working (include in planning)</label>' +
    '<p class="muted" id="dMsg"></p><div class="row"><button class="pri" id="dSave">Save</button><button data-close>Cancel</button></div>', m => {
    attachAuto(m.querySelector('#dHome'));
    m.querySelector('#dSave').onclick = async () => {
      const msg = m.querySelector('#dMsg'), oldAddr = d.home_address;
      d.name = m.querySelector('#dName').value.trim() || 'Driver'; d.phone = m.querySelector('#dPhone').value.trim();
      d.home_address = m.querySelector('#dHome').value.trim(); d.start_from = m.querySelector('#dStart').value;
      d.max_stops = +m.querySelector('#dMax').value || null; d.active = m.querySelector('#dActive').checked;
      msg.textContent = 'Saving…';
      try {
        if (d.home_address !== oldAddr || d.home_lat == null || m.querySelector('#dHome').dataset.pick) {
          if (!(await geoDriver(d, m.querySelector('#dHome')))) { msg.textContent = 'Could not find that address. Pick one from the suggestions.'; return; }
        }
        const row = { business_id: biz.id, name: d.name, phone: d.phone, home_address: d.home_address, home_lat: d.home_lat, home_lng: d.home_lng, start_from: d.start_from, max_stops: d.max_stops, active: d.active };
        if (d.id) must(await sb.from('drivers').update(row).eq('id', d.id)); else must(await sb.from('drivers').insert(row));
        await loadDrivers(); m.remove(); render();
      } catch (e) { msg.textContent = e.message; }
    };
  });
}
async function geoStop(s, input) {
  if (input && input.dataset.pick && input.dataset.pick === input.value.trim() && input.dataset.lat) { s.lat = +input.dataset.lat; s.lng = +input.dataset.lng; return true; }
  const g = await geocode(s.address); s.lat = g ? g.lat : null; s.lng = g ? g.lng : null; s.geo_failed = !g; return !!g;
}
function editStop(i) {
  const s = i == null ? { rego: '', address: '', notes: '' } : Object.assign({}, stops[i]);
  modal('<h2>' + (i == null ? 'Add stop' : 'Edit stop') + '</h2><label for="sRego">REGO</label><input id="sRego" value="' + esc(s.rego) + '" autocapitalize="characters">' +
    '<label for="sAddr">Address</label><input id="sAddr" value="' + esc(s.address) + '" placeholder="Start typing, then pick from the list">' +
    '<label for="sNotes">Notes (contact, access, time)</label><input id="sNotes" value="' + esc(s.notes) + '">' +
    '<p class="muted" id="sMsg"></p><div class="row"><button class="pri" id="sSave">Save</button><button data-close>Cancel</button></div>', m => {
    attachAuto(m.querySelector('#sAddr'));
    m.querySelector('#sSave').onclick = async () => {
      const msg = m.querySelector('#sMsg'), old = s.address;
      s.rego = m.querySelector('#sRego').value.trim().toUpperCase(); s.address = m.querySelector('#sAddr').value.trim(); s.notes = m.querySelector('#sNotes').value.trim();
      if (!s.rego || !s.address) { msg.textContent = 'REGO and address are needed.'; return; }
      msg.textContent = 'Finding the address…';
      try {
        if (s.address !== old || s.lat == null || m.querySelector('#sAddr').dataset.pick) if (!(await geoStop(s, m.querySelector('#sAddr')))) { msg.textContent = 'Could not find that address. Pick one from the suggestions.'; return; }
        const row = { business_id: biz.id, day: curDay, rego: s.rego, address: s.address, notes: s.notes, lat: s.lat, lng: s.lng };
        let saved;
        if (s.id) saved = must(await sb.from('stops').update(row).eq('id', s.id).select()); else saved = must(await sb.from('stops').insert(row).select());
        if (routes.length && saved && saved[0] && saved[0].status !== 'done') {
          msg.textContent = 'Fitting it into the planned routes…';
          const who = await fitStop(saved[0], curDay, s.id ? s.driver_id : null);
          toast(who ? 'Added to ' + who.name + '\'s route. Their link updates by itself.' : 'Saved. No driver could take it, so it is unassigned.', 6000);
        } else if (!routes.length) await clearPlan(curDay);
        await loadDay(); m.remove(); render();
      } catch (e) { msg.textContent = e.message; }
    };
  });
}
/* ---------- mid-day changes: touch only the affected driver's route ---------- */
async function replanDriver(driverId, day) {
  const d = driverById(driverId); if (!d) return;
  const s = set();
  const r = must(await sb.from('routes').select('*').eq('business_id', biz.id).eq('day', day).eq('driver_id', driverId).maybeSingle());
  const mine = must(await sb.from('stops').select('*').eq('business_id', biz.id).eq('day', day).eq('driver_id', driverId)).filter(x => x.status !== 'cancelled' && x.lat != null);
  if (!mine.length) { if (r) must(await sb.from('routes').delete().eq('business_id', biz.id).eq('day', day).eq('driver_id', driverId)); return; }
  const start = r ? r.start_point : (d.start_from === 'depot' && s.depot ? { a: s.depot.address, p: [s.depot.lat, s.depot.lng] } : { a: d.home_address, p: [d.home_lat, d.home_lng] });
  const done = mine.filter(x => x.status === 'done').sort((a, b) => String(a.done_at).localeCompare(String(b.done_at)));
  const todo = mine.filter(x => x.status !== 'done');
  const pts = [{ lat: start.p[0], lng: start.p[1] }].concat(done, todo, [{ lat: d.home_lat, lng: d.home_lng }]), H = pts.length - 1;
  const { D, K } = await buildMatrix(pts);
  const from = done.length; // last done stop, or the start
  const ord = Core.optimiseRoute(D, from, H, todo.map((x, k) => 1 + done.length + k));
  const path = [0].concat(done.map((x, k) => 1 + k), ord, [H]), legs = []; let km = 0, t = toMins(s.startTime);
  for (let i = 0; i < path.length - 1; i++) { legs.push(Math.round(D[path[i]][path[i + 1]])); km += K[path[i]][path[i + 1]] / 1000; }
  const svc = +s.serviceMin || 0;
  for (let i = 1; i < path.length - 1; i++) { t += legs[i - 1] / 60; const x = pts[path[i]];
    must(await sb.from('stops').update(x.status === 'done' ? { seq: i } : { seq: i, eta_min: Math.round(t) }).eq('id', x.id)); t += svc; }
  t += legs[legs.length - 1] / 60;
  const row = { start_point: start, home_point: { a: d.home_address, p: [d.home_lat, d.home_lng] }, legs, km: Math.round(km * 10) / 10, finish_min: Math.round(t), service_min: svc, driver_order: null };
  if (r) must(await sb.from('routes').update(row).eq('business_id', biz.id).eq('day', day).eq('driver_id', driverId));
  else must(await sb.from('routes').insert(Object.assign({ business_id: biz.id, day, driver_id: driverId }, row)));
}
// put one new or changed stop on the driver who can reach it most easily, then re-order only that driver's remaining stops
async function fitStop(stop, day, prevDriver) {
  const act = drivers.filter(d => d.active && d.home_lat != null); if (!act.length || stop.lat == null) return null;
  const all = must(await sb.from('stops').select('*').eq('business_id', biz.id).eq('day', day)).filter(x => x.id !== stop.id && x.status !== 'cancelled' && x.lat != null);
  let cands = stop.pinned_driver_id ? act.filter(d => d.id === stop.pinned_driver_id) : act;
  cands = cands.filter(d => !d.max_stops || all.filter(x => x.driver_id === d.id).length < d.max_stops);
  if (!cands.length) { must(await sb.from('stops').update({ driver_id: null, seq: null, eta_min: null }).eq('id', stop.id)); if (prevDriver) await replanDriver(prevDriver, day); return null; }
  // points: the stop, then per driver: where they are now (last done stop or start), their remaining stops, home
  const pts = [stop], segs = [];
  for (const d of cands) {
    const r = routes.find(x => x.driver_id === d.id && x.day === day) || routes.find(x => x.driver_id === d.id);
    const mine = all.filter(x => x.driver_id === d.id).sort((a, b) => (a.seq || 0) - (b.seq || 0));
    const last = mine.filter(x => x.status === 'done').pop();
    const here = last || (r ? { lat: r.start_point.p[0], lng: r.start_point.p[1] } : (d.start_from === 'depot' && set().depot ? set().depot : { lat: d.home_lat, lng: d.home_lng }));
    const seq = [here].concat(mine.filter(x => x.status !== 'done'), [{ lat: d.home_lat, lng: d.home_lng }]);
    segs.push({ d, idx: seq.map(p => pts.push(p) - 1) });
  }
  const { D } = await buildMatrix(pts);
  let best = null;
  for (const g of segs) for (let i = 0; i < g.idx.length - 1; i++) {
    const a = g.idx[i], b = g.idx[i + 1], c = D[a][0] + D[0][b] - D[a][b];
    if (!best || c < best.c) best = { c, d: g.d };
  }
  must(await sb.from('stops').update({ driver_id: best.d.id, status: 'pending' }).eq('id', stop.id));
  await replanDriver(best.d.id, day);
  if (prevDriver && prevDriver !== best.d.id) await replanDriver(prevDriver, day);
  return best.d;
}
async function cancelStop(s) {
  must(await sb.from('stops').update({ status: 'cancelled', driver_id: null, seq: null, eta_min: null }).eq('id', s.id));
  if (s.driver_id) await replanDriver(s.driver_id, curDay);
}

async function clearPlan(day) { must(await sb.from('routes').delete().eq('business_id', biz.id).eq('day', day)); }

/* ---------- import ---------- */
async function readFile(file) {
  try {
    let rows, drv = [];
    if (/\.(xlsx|xls|ods)$/i.test(file.name)) {
      await loadXLSX();
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      const get = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '', dateNF: 'yyyy-mm-dd' });
      const names = wb.SheetNames, dn = names.find(n => /driver/i.test(n));
      const sn = names.find(n => /stop/i.test(n)) || names.find(n => n !== dn && !/how|help|read/i.test(n));
      rows = sn ? get(sn) : []; if (dn) drv = Core.rowsToDrivers(get(dn));
    } else rows = Core.parseCSV(await file.text());
    const parsed = rows.length > 1 || !drv.length ? Core.rowsToStops(rows) : { stops: [], warnings: [] };
    if (!feat.week_planning) parsed.stops.forEach(s => { s.date = ''; });
    previewImport(parsed, file.name, drv);
  } catch (e) { fail(e, 'Import failed'); }
}
async function saveDrivers(list) {
  let added = 0, updated = 0;
  for (const x of list) {
    let d = drivers.find(dd => dd.name.toLowerCase() === x.name.toLowerCase());
    const row = { business_id: biz.id, name: x.name, phone: x.phone || (d && d.phone) || '', home_address: x.home, start_from: x.startFrom, max_stops: +x.maxStops || null };
    if (!d || d.home_address !== x.home || d.home_lat == null) { const g = await geocode(x.home); row.home_lat = g ? g.lat : null; row.home_lng = g ? g.lng : null; }
    if (d) { must(await sb.from('drivers').update(row).eq('id', d.id)); updated++; } else { must(await sb.from('drivers').insert(row)); added++; }
  }
  await loadDrivers(); return { added, updated };
}
function previewImport(parsed, name, drv) {
  const { stops: list, warnings } = parsed, dated = list.some(s => s.date), nDays = new Set(list.map(s => s.date || curDay)).size;
  modal('<h2>Import ' + esc(name) + '</h2>' + (drv.length ? '<p>' + drv.length + ' drivers on the Drivers sheet will be saved.</p>' : '') + '<p>' + list.length + ' stops found' + (nDays > 1 ? ' across ' + nDays + ' days' : '') + '.</p>' +
    (warnings.length ? '<div class="card warn">' + warnings.slice(0, 8).map(esc).join('<br>') + '</div>' : '') +
    '<div style="max-height:40vh;overflow:auto"><table><thead><tr>' + (dated ? '<th>Date</th>' : '') + '<th>REGO</th><th>Address</th><th>Driver</th></tr></thead><tbody>' +
    list.slice(0, 200).map(s => '<tr>' + (dated ? '<td>' + esc(s.date ? shortDate(s.date) : 'Selected day') + '</td>' : '') + '<td>' + esc(s.rego) + '</td><td>' + esc(s.address) + '</td><td>' + esc(s.driverName) + '</td></tr>').join('') + '</tbody></table></div>' +
    '<p class="muted" id="impMsg"></p><div class="row" style="margin-top:12px"><button class="pri" id="impReplace">' + (list.length ? (nDays > 1 ? 'Replace stops on these days' : 'Replace this day\'s stops') : 'Save drivers') + '</button>' + (list.length ? '<button id="impAdd">Add to ' + (nDays > 1 ? 'these days' : 'this day') + '</button>' : '') + '<button data-close>Cancel</button></div>', m => {
    const go = async replace => {
      m.querySelectorAll('button').forEach(b => b.disabled = true); const msg = m.querySelector('#impMsg');
      try {
        if (drv.length) { msg.textContent = 'Saving drivers…'; const r = await saveDrivers(drv); toast('Drivers: ' + r.added + ' new, ' + r.updated + ' updated'); }
        if (list.length) {
          msg.textContent = 'Saving stops…';
          const days = [...new Set(list.map(s => s.date || curDay))];
          if (replace) for (const k of days) { must(await sb.from('stops').delete().eq('business_id', biz.id).eq('day', k)); }
          for (const k of days) await clearPlan(k);
          const rows = list.map(x => { const d = x.driverName ? drivers.find(dd => dd.name.toLowerCase() === x.driverName.toLowerCase()) : null;
            return { business_id: biz.id, day: x.date || curDay, rego: x.rego, address: x.address, notes: x.notes || '', pinned_driver_id: d ? d.id : null }; });
          must(await sb.from('stops').insert(rows));
          if (!days.includes(curDay)) { curDay = days.sort()[0]; $('#day').value = curDay; }
          if (days.length > 1) toast('Stops added to ' + days.length + ' days. Press Plan whole week to optimise them all.', 5000);
        }
        m.remove(); await loadDay(); render();
      } catch (e) { console.error(e); msg.className = 'warn'; msg.textContent = 'Import failed: ' + (e.message || e) + (e.details ? ' (' + e.details + ')' : ''); m.querySelectorAll('button').forEach(b => b.disabled = false); }
    };
    m.querySelector('#impReplace').onclick = () => go(true);
    const a = m.querySelector('#impAdd'); if (a) a.onclick = () => go(false);
  });
}

/* ---------- planning ---------- */
let planning = false;
async function planDay(day, status) {
  const ds = must(await sb.from('stops').select('*').eq('business_id', biz.id).eq('day', day)).filter(x => x.status !== 'cancelled');
  const act = drivers.filter(d => d.active);
  if (!act.length) throw new Error('Add a driver who is working first.');
  const bad = act.filter(d => d.home_lat == null); if (bad.length) throw new Error(bad[0].name + '\'s home address is not found. Fix it on the Drivers tab.');
  const s = set();
  if (act.some(d => d.start_from === 'depot')) {
    if (!s.depot || !s.depot.address) throw new Error('A driver starts at the depot but no depot address is set in Settings.');
    if (s.depot.lat == null) { const g = await geocode(s.depot.address); if (!g) throw new Error('Depot address not found.'); s.depot.lat = g.lat; s.depot.lng = g.lng; }
  }
  let n = 0;
  let approx = 0;
  for (const x of ds) if (x.lat == null) { status('Finding addresses… ' + (++n)); const g = await (typeof geocodeLoose === 'function' ? geocodeLoose : geocode)(x.address);
    if (g) { x.lat = g.lat; x.lng = g.lng; const upd = { lat: g.lat, lng: g.lng };
      if (g.approx) { approx++; if (!/approximate location/.test(x.notes || '')) upd.notes = [x.notes, 'approximate location (suburb only)'].filter(Boolean).join(' · '); }
      must(await sb.from('stops').update(upd).eq('id', x.id)); } }
  const ok = ds.filter(x => x.lat != null), pts = [], R = [];
  act.forEach(d => { const st = d.start_from === 'depot' ? { address: s.depot.address, lat: s.depot.lat, lng: s.depot.lng } : { address: d.home_address, lat: d.home_lat, lng: d.home_lng };
    R.push({ start: pts.push(st) - 1, end: pts.push({ address: d.home_address, lat: d.home_lat, lng: d.home_lng }) - 1, seq: [], cap: d.max_stops || Infinity, d }); });
  const base = pts.length; ok.forEach(x => pts.push(x));
  status('Working out travel times between ' + pts.length + ' places…');
  const { D, K } = await buildMatrix(pts);
  const free = [], locked = {};
  ok.forEach((x, i) => { const r = R.findIndex(r => r.d.id === x.pinned_driver_id); if (r >= 0) { R[r].seq.push(base + i); locked[base + i] = true; } else free.push(base + i); });
  status('Optimising…'); await sleep(20);
  const res = Core.planRoutes(D, R, free, { serviceSec: (+s.serviceMin || 0) * 60, balance: +s.balance, locked, daySec: Math.max(0, toMins(s.endTime) - toMins(s.startTime)) * 60 });
  const upd = [], rrows = [];
  res.routes.forEach((r, k) => {
    const d = R[k].d, path = [r.start].concat(r.seq, [r.end]), legs = [];
    let km = 0, t = toMins(s.startTime);
    for (let i = 0; i < path.length - 1; i++) { legs.push(Math.round(D[path[i]][path[i + 1]])); km += K[path[i]][path[i + 1]] / 1000; }
    r.seq.forEach((p, i) => { t += legs[i] / 60; const x = ok[p - base]; upd.push({ id: x.id, driver_id: d.id, seq: i + 1, eta_min: Math.round(t) }); t += +s.serviceMin || 0; });
    t += legs[r.seq.length] / 60;
    if (r.seq.length) rrows.push({ business_id: biz.id, day, driver_id: d.id, start_point: { a: pts[r.start].address, p: [pts[r.start].lat, pts[r.start].lng] }, home_point: { a: d.home_address, p: [d.home_lat, d.home_lng] },
      legs, km: Math.round(km * 10) / 10, finish_min: Math.round(t), service_min: +s.serviceMin || 0 });
  });
  status('Saving routes…');
  const assigned = new Set(upd.map(u => u.id));
  for (const u of upd) must(await sb.from('stops').update({ driver_id: u.driver_id, seq: u.seq, eta_min: u.eta_min }).eq('id', u.id));
  const un = ds.filter(x => !assigned.has(x.id)).map(x => x.id);
  if (un.length) must(await sb.from('stops').update({ driver_id: null, seq: null, eta_min: null }).in('id', un));
  await clearPlan(day);
  if (rrows.length) must(await sb.from('routes').insert(rrows));
  if (set().provider !== 'google') for (const r of rrows) {
    const ids = upd.filter(u => u.driver_id === r.driver_id).sort((a, b) => a.seq - b.seq).map(u => u.id);
    const line = await osrmLine([{ lat: r.start_point.p[0], lng: r.start_point.p[1] }].concat(ids.map(id => ok.find(x => x.id === id)), [{ lat: r.home_point.p[0], lng: r.home_point.p[1] }]));
    if (line) lines[r.driver_id + ':' + ids.join(',')] = line;
  }
  return { bad: ds.length - ok.length, unassigned: un.length, approx };
}
async function plan() {
  if (planning) return; planning = true;
  const st = m => { const el = $('#planStatus'); if (el) el.textContent = m; }, b = $('#planBtn'); if (b) b.disabled = true;
  try { const r = await planDay(curDay, st); await loadDay(); toast('Routes ready' + (r.bad ? '. ' + r.bad + ' addresses were not found, see the Stops list.' : '') + (r.approx ? ' ' + r.approx + ' placed by suburb only.' : ''), 7000); setTab('routes'); }
  catch (e) { st(e.message); fail(e); } finally { planning = false; const bb = $('#planBtn'); if (bb) bb.disabled = false; }
}
async function planWeek(btn) {
  const ds = weekDays().filter(k => week[k] && week[k].n);
  if (!ds.length) return toast('No stops this week yet.');
  planning = true; btn.disabled = true; const errs = [];
  for (let i = 0; i < ds.length; i++) { btn.textContent = 'Planning ' + shortDate(ds[i]) + ' (' + (i + 1) + ' of ' + ds.length + ')…';
    try { await planDay(ds[i], () => {}); } catch (e) { errs.push(shortDate(ds[i]) + ': ' + e.message); } }
  planning = false; await loadDay(); render();
  toast(errs.length ? 'Some days could not be planned. ' + errs.join(' ') : 'Planned ' + ds.length + ' days.', 7000);
}

/* ---------- sending ---------- */
const termText = t => { const tm = (biz.branding && biz.branding.terms) || {}; return t.replace(/\bstops\b/g, (tm.job ? tm.job.toLowerCase() + 's' : 'stops')); };
const driverUrl = d => location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '') + 'driver.html?t=' + d.link_token;
function sendRoute(ri) {
  const x = routeData(routes[ri]), link = driverUrl(x.d), brand = (biz.branding && biz.branding.appName) || biz.name;
  const lines_ = [brand + ': your route for ' + shortDate(curDay) + ' is ready (' + x.stops.length + ' stops, start ' + fmtTime(toMins(set().startTime)) + ').', 'Open it here: ' + link];
  const msg = termText(lines_.join('\n')), phone = (x.d.phone || '').replace(/[^\d+]/g, '');
  const sms = 'sms:' + phone + (/iPhone|iPad|Mac/i.test(navigator.userAgent) ? '&' : '?') + 'body=' + encodeURIComponent(msg);
  const wa = 'https://wa.me/' + phone.replace(/^\+/, '').replace(/^0/, '61') + '?text=' + encodeURIComponent(msg);
  const mark = async () => { try { must(await sb.from('routes').update({ sent_at: new Date().toISOString() }).eq('business_id', biz.id).eq('day', curDay).eq('driver_id', x.d.id)); await loadDay(); } catch (e) {} };
  modal('<h2>Send to ' + esc(x.d.name) + '</h2><p class="muted">The link is ' + esc(x.d.name) + '\'s personal link. It always opens that day\'s route, so it can be saved on their phone.</p>' +
    '<textarea id="msg" readonly style="min-height:120px">' + esc(msg) + '</textarea>' +
    '<div class="row" style="margin-top:10px"><button class="pri" id="cp">Copy message</button>' + (navigator.share ? '<button id="sh">Share…</button>' : '') +
    (phone ? '<a class="btn" id="smsA" href="' + esc(sms) + '">Text message</a><a class="btn" id="waA" target="_blank" rel="noopener" href="' + esc(wa) + '">WhatsApp</a>' : '') +
    '<a class="btn" target="_blank" rel="noopener" href="' + esc(link + '&d=' + curDay) + '">Preview driver view</a><button data-close>Close</button></div>' +
    (phone ? '' : '<p class="muted">Add the driver\'s mobile number to send by text or WhatsApp.</p>'), m => {
    m.querySelector('#cp').onclick = async () => { try { await navigator.clipboard.writeText(msg); } catch (e) { m.querySelector('#msg').select(); document.execCommand('copy'); } toast('Copied'); mark(); };
    const sh = m.querySelector('#sh'); if (sh) sh.onclick = () => navigator.share({ text: msg }).then(mark).catch(() => {});
    ['#smsA', '#waA'].forEach(id => { const a = m.querySelector(id); if (a) a.addEventListener('click', mark); });
  });
}

/* ---------- events ---------- */
function bind() {
  document.querySelectorAll('nav.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  $('#day').value = curDay;
  $('#day').onchange = e => changeDay(e.target.value || todayStr());
  $('#maptoggle').onclick = () => { document.body.classList.toggle('showmap'); map && map.resize(); drawMap(); };
  $('#filepick').onchange = e => { const f = e.target.files[0]; if (f) readFile(f); e.target.value = ''; };
  $('#panel').addEventListener('change', async e => {
    const a = e.target.dataset.assign; if (a == null) return;
    try { must(await sb.from('stops').update({ pinned_driver_id: e.target.value || null }).eq('id', stops[+a].id)); stops[+a].pinned_driver_id = e.target.value || null; toast('Saved. Optimise again to apply.'); } catch (err) { fail(err); }
  });
  $('#panel').addEventListener('click', async e => {
    const t = e.target.closest('button,a'); if (!t) return;
    const ds = t.dataset;
    try {
      if (t.id === 'importBtn') $('#filepick').click();
      else if (t.id === 'addStop') editStop(null);
      else if (t.id === 'goDrivers') setTab('drivers');
      else if (t.id === 'tplBtn') { e.preventDefault(); download('stops-template.csv', 'Date,REGO,Address,Suburb,State,Postcode,Driver,Notes\n,ABC123,12 Example St,Parramatta,NSW,2150,,Call on arrival\n', 'text/csv'); }
      else if (t.id === 'clearStops') { if (ds.sure) { must(await sb.from('stops').delete().eq('business_id', biz.id).eq('day', curDay)); await clearPlan(curDay); await loadDay(); render(); } else { ds.sure = 1; t.textContent = 'Tap again to clear'; } }
      else if (t.id === 'planBtn') plan();
      else if (t.id === 'planWeek') planWeek(t);
      else if (ds.day) changeDay(ds.day);
      else if (ds.editstop != null) editStop(+ds.editstop);
      else if (ds.cancelstop != null) { const s = stops[+ds.cancelstop]; if (!ds.sure) { t.dataset.sure = 1; t.textContent = 'Tap again to cancel'; t.classList.add('danger'); return; }
        await cancelStop(s); await loadDay(); render(); toast('Cancelled. ' + ((driverById(s.driver_id) || {}).name || 'The driver') + '\'s route was re-ordered and their link updates by itself.', 6000); }
      else if (ds.restore != null) { const s = stops[+ds.restore]; must(await sb.from('stops').update({ status: 'pending' }).eq('id', s.id));
        const who = routes.length ? await fitStop(Object.assign({}, s, { status: 'pending' }), curDay, null) : null; await loadDay(); render(); toast(who ? 'Restored and added to ' + who.name + '\'s route.' : 'Restored.'); }
      else if (ds.delstop != null) { const s = stops[+ds.delstop]; must(await sb.from('stops').delete().eq('id', s.id)); if (s.driver_id) await replanDriver(s.driver_id, curDay); else if (!routes.length) await clearPlan(curDay); await loadDay(); render(); }
      else if (t.id === 'addDrv') editDriver(null);
      else if (ds.editdrv != null) editDriver(+ds.editdrv);
      else if (ds.deldrv != null) { if (ds.sure) { must(await sb.from('drivers').delete().eq('id', drivers[+ds.deldrv].id)); await loadDrivers(); await loadDay(); render(); } else { ds.sure = 1; t.textContent = 'Remove?'; } }
      else if (ds.copylink != null) { const u = driverUrl(drivers[+ds.copylink]); try { await navigator.clipboard.writeText(u); toast('Link copied'); } catch (err) { modal('<p>' + esc(u) + '</p><button data-close>Close</button>'); } }
      else if (ds.togglelink != null) { const d = drivers[+ds.togglelink]; must(await sb.from('drivers').update({ link_enabled: !d.link_enabled }).eq('id', d.id)); await loadDrivers(); render(); }
      else if (ds.newlink != null) { if (ds.sure) { const d = drivers[+ds.newlink], tok = [...crypto.getRandomValues(new Uint8Array(18))].map(b => b.toString(16).padStart(2, '0')).join('');
        must(await sb.from('drivers').update({ link_token: tok, link_enabled: true }).eq('id', d.id)); await loadDrivers(); render(); toast('New link made. The old link no longer works.'); } else { ds.sure = 1; t.textContent = 'Old link stops working. Tap again'; } }
      else if (ds.send != null) sendRoute(+ds.send);
      else if (t.id === 'refresh') { await loadDay(); render(); }
      else if (t.id === 'exportPlan') {
        const out = [['Driver', 'Order', 'ETA', 'REGO', 'Address', 'Notes', 'Status', 'Done at']];
        routes.forEach(r => { const x = routeData(r); if (x.d) x.stops.forEach((s, i) => out.push([x.d.name, i + 1, fmtTime(s.eta_min), s.rego, s.address, s.notes || '', s.status, s.done_at ? new Date(s.done_at).toLocaleTimeString('en-AU') : ''])); });
        download('routes-' + curDay + '.csv', out.map(r => r.map(csvCell).join(',')).join('\n'), 'text/csv');
      }
      else if (ds.period) { repPeriod = ds.period; render(); }
      else if (t.id === 'exportReport') {
        const d = await reportData(), out = [['Date', 'Driver', 'Stops', 'Completed', 'Km', 'Drive minutes', 'Home by']];
        d.routes.forEach(r => { const dr = driverById(r.driver_id); const ss = d.stops.filter(s => s.driver_id === r.driver_id && s.day === r.day);
          out.push([r.day, dr ? dr.name : '', ss.length, ss.filter(s => s.status === 'done').length, (+r.km).toFixed(1), Math.round((r.legs || []).reduce((a, b) => a + b, 0) / 60), fmtTime(r.finish_min)]); });
        download('report-' + repPeriod + '-' + curDay + '.csv', out.map(r => r.map(csvCell).join(',')).join('\n'), 'text/csv');
      }
      else if (t.id === 'saveSettings') await saveSettings();
      else if (t.id === 'signOut') { await sb.auth.signOut(); location.replace('index.html'); }
    } catch (err) { fail(err); }
  });
}
async function saveSettings() {
  const s = Object.assign({}, set()), v = id => $(id) ? $(id).value.trim() : '';
  s.startTime = v('#sStart') || '06:00'; s.endTime = v('#sEnd') || '17:00'; s.serviceMin = +v('#sSvc') || 0; s.balance = +v('#sBal');
  s.country = v('#sCountry').toUpperCase(); s.region = v('#sRegion'); s.perLink = +v('#sPer') || 9;
  if ($('#sProv')) { s.provider = v('#sProv'); s.gkey = v('#sKey'); if (s.provider === 'google' && !s.gkey) { toast('Add a Google key or use the free map.'); s.provider = 'free'; } }
  const dep = v('#sDepot');
  if (dep) { const inp = $('#sDepot');
    if (inp.dataset.pick === dep && inp.dataset.lat) s.depot = { address: dep, lat: +inp.dataset.lat, lng: +inp.dataset.lng };
    else if (!s.depot || s.depot.address !== dep) { const g = await geocode(dep); if (!g) return toast('Could not find the depot address. Pick one from the suggestions.'); s.depot = { address: dep, lat: g.lat, lng: g.lng }; } }
  else s.depot = null;
  if (support && !support.edit) return toast(VIEW_ONLY, 5000);
  if (support) must(await sb.rpc('cc_update_settings', { p_id: biz.id, p_name: v('#bName'), p_settings: s, p_phone: v('#bPhone') }));
  else must(await sb.rpc('update_my_business', { p_name: v('#bName'), p_settings: s, p_phone: v('#bPhone') }));
  const provChanged = (s.provider + s.gkey) !== (set().provider + (set().gkey || ''));
  HCM.settings = s; biz.name = v('#bName') || biz.name; $('#bizname').textContent = biz.name;
  if (provChanged) { location.reload(); return; }
  toast('Settings saved'); render();
}
boot().catch(e => { $('#panel').innerHTML = '<p class="warn">Could not load: ' + esc(e.message) + '</p>'; console.error(e); });
}
