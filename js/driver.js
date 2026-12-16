/* Driver page: opened from the driver's personal link (driver.html?t=TOKEN). One stop at a time. */
{
const qs = new URLSearchParams(location.search), token = qs.get('t') || '';
let termsOn = false, day = qs.get('d') || todayStr(), data = null, msg = '', mapOpen = false, autoNav = true;
try { autoNav = localStorage.getItem('hcm-autonav') !== '0'; } catch (e) {}
const QKEY = 'hcm-queue-' + token;
const preview = qs.get('preview') === '1'; // opened from admin or Command Centre: try it without saving
const nowMins = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const nav = p => 'https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=' + encodeURIComponent(p[0] + ',' + p[1]);
const panel = $('#panel');

/* offline-safe calls: failed updates are queued and retried */
function queue() { try { return JSON.parse(localStorage.getItem(QKEY)) || []; } catch (e) { return []; } }
function setQueue(q) { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (e) {} }
async function call(fn, args) {
  if (preview) return;
  const r = await Promise.resolve(sb.rpc(fn, args)).catch(e => ({ error: e }));
  if (r.error) { console.warn('Update not sent', fn, r.error); const q = queue(); q.push({ fn, args }); setQueue(q); showSync(); }
}
async function flush() {
  if (preview) return;
  let q = queue(); if (!q.length) return;
  const left = [];
  for (const it of q) { const r = await Promise.resolve(sb.rpc(it.fn, it.args)).catch(e => ({ error: e })); if (r.error) left.push(it); }
  setQueue(left); showSync();
}
function showSync() { const el = $('#sync'); if (el) el.hidden = !queue().length; }
window.addEventListener('online', flush); setInterval(flush, 30000);

async function load() {
  const r = await sb.rpc('driver_day', { p_token: token, p_day: day });
  if (r.error) throw r.error;
  data = r.data;
  if (data.error) return;
  applyBrand(data.branding); if (!termsOn) { termsOn = true; applyTerms(data.branding && data.branding.terms); }
  document.title = (data.branding && data.branding.appName || data.business) + ': ' + data.driver;
  data.stops.forEach(s => { s.done = s.status === 'done'; });
  if (preview && !document.getElementById('pvbar')) { const b = document.createElement('div'); b.id = 'pvbar'; b.className = 'support-bar'; b.textContent = 'Preview: this is what the driver sees. Nothing you tap here is saved.'; document.body.prepend(b); }
  // apply any queued changes not yet on the server
  queue().forEach(it => { if (it.fn === 'driver_set_done') { const s = data.stops.find(x => x.id === it.args.p_stop); if (s) s.done = it.args.p_done; } });
}
const feat = () => (data && data.features) || {};
const canReorder = () => feat().driver_reorder !== false;
function list() {
  const o = data.route && data.route.order;
  const l = data.stops.slice();
  if (o && o.length) l.sort((a, b) => (o.indexOf(a.id) + 1 || 999) - (o.indexOf(b.id) + 1 || 999));
  return l;
}
function header() {
  return '<div class="dvhead"><img data-brand-logo alt="" ' + (data && data.branding && data.branding.logo ? 'src="' + esc(data.branding.logo) + '"' : 'hidden') + '><b>' + esc(data ? (data.branding && data.branding.appName) || data.business : '') + '</b></div>';
}
function dayPicker() {
  const t = todayStr(), tm = new Date(); tm.setDate(tm.getDate() + 1); const tmr = ymd(tm);
  return '<div class="row" style="margin:0 0 8px">' + [[t, 'Today'], [tmr, 'Tomorrow']].map(([k, l]) => '<button class="sm' + (k === day ? ' pri' : '') + '" data-day="' + k + '">' + l + '</button>').join('') + '</div>';
}
function paint() {
  if (!data || data.error) {
    panel.innerHTML = '<div class="dv"><h1>' + (data && data.error === 'business' ? 'Not available' : 'Link not working') + '</h1><p>' +
      (data && data.error === 'business' ? 'This account is paused. Please contact the office.' : 'This route link is not valid any more. Ask the office for your new link.') + '</p></div>';
    return;
  }
  const L_ = list(), todo = L_.filter(s => !s.done), done = L_.filter(s => s.done), cur = todo[0], n = done.length;
  let h = header() + '<div class="dv">' + dayPicker() + '<p class="muted" style="margin:0">' + esc(longDate(day)) + '</p><h1>' + esc(data.driver) + '\'s route</h1>' +
    '<p class="warn muted" id="sync"' + (queue().length ? '' : ' hidden') + '>Offline. Your ticks are saved on this phone and will be sent when you have signal.</p>';
  if (!data.route || !L_.length) { panel.innerHTML = h + '<div class="card"><h2>No route yet</h2><p>There is no route for ' + esc(day === todayStr() ? 'today' : shortDate(day)) + ' yet. The office will send you a message when it is ready.</p><button id="reload">Check again</button></div></div>'; return; }
  h += '<div class="progress" style="margin-top:10px" aria-label="' + n + ' of ' + L_.length + ' done"><i style="width:' + (100 * n / L_.length) + '%"></i></div>' +
    '<p class="muted" style="margin:4px 0 12px">' + n + ' of ' + L_.length + ' done' + (cur && data.route.fin ? ' · home by about ' + fmtTime(data.route.fin) : '') + '</p>';
  if (cur) {
    h += '<div class="card" style="border:2px solid var(--brand)"><div class="row between"><span class="muted">Stop ' + (L_.indexOf(cur) + 1) + ' of ' + L_.length + '</span>' + (cur.t != null ? '<span class="muted">Due about ' + fmtTime(cur.t) + '</span>' : '') + '</div>' +
      '<div class="bigrego">' + esc(cur.r) + '</div><div style="font-size:18px">' + esc(cur.a) + '</div>' + (cur.n ? '<div class="muted" style="margin-top:4px">' + esc(cur.n) + '</div>' : '') +
      '<a class="btn pri big" style="margin-top:14px" target="_blank" rel="noopener" href="' + esc(nav(cur.p)) + '">Navigate</a>' +
      '<button class="ink big" style="margin-top:8px" id="doneBtn" data-id="' + esc(cur.id) + '">Complete, next stop</button>' +
      (canReorder() && todo.length > 1 ? '<button class="sm" style="margin-top:8px;width:100%" data-mv="last" data-id="' + esc(cur.id) + '">Skip for now (do it last)</button>' : '') + '</div>' +
      '<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" id="autoNav"' + (autoNav ? ' checked' : '') + '> Start navigation to the next stop after Complete</label>';
  } else {
    const last = done.map(s => s.done_at).filter(Boolean).sort().pop();
    h += '<div class="card" style="border:2px solid var(--ok)"><h2 class="ok" style="margin:0 0 4px">Day finished</h2><p style="margin:0">All ' + L_.length + ' inspections done' + (last ? ', the last at ' + esc(new Date(last).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })) : '') + '. Drive home safely.</p>' +
      '<a class="btn pri big" style="margin-top:12px" target="_blank" rel="noopener" href="' + esc(nav(data.route.home.p)) + '">Navigate home</a></div>';
  }
  if (msg) h += '<p class="notice">' + esc(msg) + '</p>';
  if (todo.length > 1) {
    h += '<h3 style="margin-top:18px">Coming up</h3>' + (canReorder() ? '<p class="muted" style="margin:2px 0 0">Change the order with the arrows, or tap Do next.</p>' : '') + '<ol class="stops">' +
      todo.slice(1).map((s, k) => '<li><span class="num" style="background:var(--brand)">' + (L_.indexOf(s) + 1) + '</span><div><span class="rego">' + esc(s.r) + '</span>' + (s.t != null ? ' <span class="muted">' + fmtTime(s.t) + '</span>' : '') + '<div>' + esc(s.a) + '</div>' + (s.n ? '<div class="muted">' + esc(s.n) + '</div>' : '') +
        (canReorder() ? '<button class="sm" style="margin-top:6px" data-mv="next" data-id="' + esc(s.id) + '">Do next</button></div><div style="display:grid;gap:4px"><button class="sm" aria-label="Move up" data-mv="up" data-id="' + esc(s.id) + '">▲</button><button class="sm" aria-label="Move down" data-mv="down" data-id="' + esc(s.id) + '"' + (k === todo.length - 2 ? ' disabled' : '') + '>▼</button></div>' : '</div><span></span>') + '</li>').join('') +
      '<li><span class="num" style="background:var(--brand-dark)">H</span><div>Home<div class="muted">' + esc(data.route.home.a) + '</div></div><span></span></li></ol>' +
      (canReorder() ? '<button class="big" id="reopt" style="margin-top:10px">Re-optimise from here</button><p class="muted" style="margin-top:4px">Puts the remaining stops in the best order from where you are now, finishing at home.</p>' : '');
  }
  if (done.length) h += '<details style="margin-top:14px"><summary class="muted" style="cursor:pointer;min-height:44px;display:flex;align-items:center">Completed (' + done.length + ')</summary><ol class="stops">' +
    done.map(s => '<li class="done"><span class="num" style="background:#8a9ba3">✓</span><div><span class="rego">' + esc(s.r) + '</span> <span class="muted">' + (s.done_at ? 'Done ' + esc(new Date(s.done_at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })) : 'Done') + '</span><div>' + esc(s.a) + '</div></div><button class="sm" data-undo="' + esc(s.id) + '">Undo</button></li>').join('') + '</ol></details>';
  h += '<details id="mapdet" style="margin-top:8px"' + (mapOpen ? ' open' : '') + '><summary class="muted" style="cursor:pointer;min-height:44px;display:flex;align-items:center">Show map</summary><div id="dmap"></div></details>' +
    '<p class="muted" style="margin-top:18px">Tip: add this page to your home screen (Share, then Add to Home Screen) so it opens like an app.</p></div>';
  panel.innerHTML = h;
  if (mapOpen) drawMap();
}
function drawMap() {
  const el = $('#dmap'); if (!el || el.dataset.on) return; el.dataset.on = 1;
  const m = L.map(el, { zoomControl: false }); addBase(m, true);
  const L_ = list(), b = [];
  L_.forEach((s, k) => { b.push(s.p); L.marker(s.p, { icon: L.divIcon({ html: pinHtml(s.done ? '#8a9ba3' : getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#1f5fa8', k + 1), className: '', iconSize: [30, 30], iconAnchor: [14, 30] }) }).addTo(m); });
  b.push(data.route.home.p); L.marker(data.route.home.p, { icon: L.divIcon({ html: pinHtml('#163f6d', 'H', true), className: '', iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(m);
  if (data.route.here) { b.push(data.route.here); L.circleMarker(data.route.here, { radius: 8, color: '#fff', weight: 3, fillColor: '#1f77d0', fillOpacity: 1 }).addTo(m); }
  L.polyline([data.route.here || data.route.start.p].concat(L_.filter(s => !s.done).map(s => s.p), [data.route.home.p]), { color: '#1f5fa8', weight: 3, dashArray: '6 8' }).addTo(m);
  m.fitBounds(b, { padding: [24, 24], maxZoom: 15 });
}
function saveOrder(here, etas) {
  data.route.order = list().map(s => s.id);
  call('driver_set_order', { p_token: token, p_day: day, p_order: data.route.order, p_here: here || null, p_etas: etas || null, p_fin: etas ? data.route.fin : null });
}
function move(id, to) {
  const all = list(), done = all.filter(s => s.done), todo = all.filter(s => !s.done), k = todo.findIndex(s => s.id === id); if (k < 0) return;
  const [s] = todo.splice(k, 1);
  const pos = to === 'up' ? Math.max(0, k - 1) : to === 'down' ? Math.min(todo.length, k + 1) : to === 'next' ? 0 : todo.length;
  todo.splice(pos, 0, s);
  data.route.order = done.concat(todo).map(x => x.id); todo.forEach(x => { x.t = null; });
  saveOrder();
}
function here() {
  return new Promise(res => { if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res([p.coords.latitude, p.coords.longitude]), () => res(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }); });
}
async function times(pts) {
  try { const c = pts.map(p => p[1].toFixed(6) + ',' + p[0].toFixed(6)).join(';');
    const r = await fetch('https://router.project-osrm.org/table/v1/driving/' + c + '?annotations=duration').then(x => x.json());
    if (r.code === 'Ok') return { D: r.durations.map(row => row.map(v => v == null ? 1e7 : v)), real: true }; } catch (e) {}
  const R = 6371000, rad = x => x * Math.PI / 180;
  const hv = (a, b) => { const dl = rad(b[0] - a[0]), dn = rad(b[1] - a[1]); const q = Math.sin(dl / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(q)); };
  return { D: pts.map(a => pts.map(b => hv(a, b) * 1.4 / 11.1)), real: false };
}
async function reoptimise(btn) {
  btn = btn || {}; btn.disabled = true; btn.textContent = 'Finding your location…';
  const all = list(), done = all.filter(s => s.done), todo = all.filter(s => !s.done);
  let pos = await here(), note = '';
  if (!pos) { const last = done.slice().sort((a, b) => String(a.done_at).localeCompare(String(b.done_at))).pop(); pos = last ? last.p : data.route.start.p; note = 'Location not available, so the route starts from your ' + (last ? 'last completed stop' : 'start point') + '. '; }
  btn.textContent = 'Re-optimising…';
  const pts = [pos].concat(todo.map(s => s.p), [data.route.home.p]), { D, real } = await times(pts);
  const ord = Core.optimiseRoute(D, 0, pts.length - 1, todo.map((s, k) => k + 1));
  let t = nowMins(), prev = 0; const svc = data.route.svc == null ? 20 : data.route.svc, etas = {};
  ord.forEach(k => { t += D[prev][k] / 60; const s = todo[k - 1]; s.t = Math.round(t); etas[s.id] = s.t; t += svc; prev = k; });
  t += D[prev][pts.length - 1] / 60; data.route.fin = Math.round(t); data.route.here = pos;
  data.route.order = done.map(s => s.id).concat(ord.map(k => todo[k - 1].id));
  saveOrder(pos, etas);
  msg = note + 'Remaining ' + todo.length + ' stops re-ordered from here, finishing at home' + (real ? '' : ' (times are estimates)') + '.';
  paint();
}
panel.addEventListener('toggle', e => { if (e.target.id === 'mapdet') { mapOpen = e.target.open; if (mapOpen) drawMap(); } }, true);
panel.addEventListener('change', e => { if (e.target.id === 'autoNav') { autoNav = e.target.checked; try { localStorage.setItem('hcm-autonav', autoNav ? '1' : '0'); } catch (err) {} } });
panel.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'reopt') return reoptimise(b);
  if (b.id === 'reload') { await load().catch(() => {}); return paint(); }
  if (b.dataset.day) { day = b.dataset.day; msg = ''; await load().catch(() => {}); return paint(); }
  if (b.id === 'doneBtn') {
    const s = data.stops.find(x => x.id === b.dataset.id); s.done = true; s.done_at = new Date().toISOString(); msg = '';
    const nxt = list().find(x => !x.done);
    if (autoNav && nxt) window.open(nav(nxt.p), '_blank', 'noopener');
    paint(); window.scrollTo(0, 0);
    call('driver_set_done', { p_token: token, p_stop: s.id, p_done: true }); return;
  }
  if (b.dataset.undo) { const s = data.stops.find(x => x.id === b.dataset.undo); s.done = false; s.done_at = null; msg = ''; paint(); call('driver_set_done', { p_token: token, p_stop: s.id, p_done: false }); return; }
  if (b.dataset.mv) { move(b.dataset.id, b.dataset.mv); msg = b.dataset.mv === 'last' ? 'Moved to the end of your list.' : ''; paint(); }
});
// pick up changes the office makes during the day (claims added or cancelled)
const ids = () => data && data.stops ? data.stops.map(s => s.id) : [];
let checking = false;
async function checkChanges() {
  if (checking || document.hidden || queue().length || !data || data.error) return;
  checking = true;
  try {
    const before = ids(), hadRoute = !!data.route;
    await load(); const after = ids();
    const added = after.filter(x => !before.includes(x)).length, removed = before.filter(x => !after.includes(x)).length;
    if (added || removed || hadRoute !== !!data.route) {
      msg = 'Your route was updated by the office' + (added || removed ? ': ' + [added ? added + ' stop' + (added > 1 ? 's' : '') + ' added' : '', removed ? removed + ' removed' : ''].filter(Boolean).join(', ') : '') + '.';
      paint(); if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate(200);
      // re-order the rest from where they are, if location is already allowed (no new prompt)
      let ok = false; try { ok = navigator.permissions && (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted'; } catch (e) {}
      if (ok && day === todayStr() && canReorder() && data.route && data.stops.some(s => !s.done)) { const m0 = msg; await reoptimise(null); msg = m0 + ' ' + msg; paint(); }
    } else paint();
  } catch (e) { console.warn('check failed', e); } finally { checking = false; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkChanges(); });
setInterval(checkChanges, 60000);
(async () => {
  if (!token) { panel.innerHTML = '<div class="dv"><h1>Driver route</h1><p>Open the route link the office sent you.</p></div>'; return; }
  try { await flush(); await load(); } catch (e) { panel.innerHTML = '<div class="dv"><h1>Can\'t load your route</h1><p>Check your signal and try again.</p><button onclick="location.reload()">Try again</button></div>'; return; }
  paint();
})();
}
