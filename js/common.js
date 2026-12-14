/* HCM Routes shared helpers. Loaded by every page after supabase-js, config.js and core.js. */
const HCM = { settings: { provider: 'free', country: 'AU', region: '' }, bias: null, business: null };
const sb = supabase.createClient(HCM_CONFIG.supabaseUrl, HCM_CONFIG.supabaseKey);
const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['#1f5fa8', '#e8590c', '#12a150', '#c2255c', '#7048e8', '#0c8599', '#b08800', '#495057', '#d6336c', '#2b8a3e'];
const uid = () => Math.random().toString(36).slice(2, 10);
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const todayStr = () => ymd(new Date());
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmtDur = s => { s = Math.round(s / 60); const h = Math.floor(s / 60), m = s % 60; return h ? h + 'h ' + String(m).padStart(2, '0') + 'm' : m + 'm'; };
const fmtTime = mins => { if (mins == null) return ''; mins = Math.round(mins); const h = Math.floor(mins / 60) % 24, m = mins % 60; return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + ' ' + (h >= 12 ? 'pm' : 'am'); };
const toMins = t => { const [h, m] = String(t || '06:00').split(':').map(Number); return h * 60 + (m || 0); };
const shortDate = k => new Date(k + 'T12:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
const longDate = k => new Date(k + 'T12:00').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });
function toast(msg, ms) { document.querySelectorAll('.toast').forEach(x => x.remove()); const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms || 2800); }
function geoCache() { try { return JSON.parse(localStorage.getItem('hcm-geo')) || {}; } catch (e) { return {}; } }
const DEFAULT_SETTINGS = { startTime: '06:00', endTime: '17:00', serviceMin: 20, balance: 1, country: 'AU', region: '', perLink: 9, depot: null, provider: 'free', gkey: '' };

/* ---------- branding (white label) ---------- */
function hexToRgb(h) { h = String(h || '').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return isNaN(n) ? null : [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function mix(a, b, t) { const x = hexToRgb(a), y = hexToRgb(b); if (!x || !y) return a; return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
function lum(h) { const c = hexToRgb(h); if (!c) return 0; const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); }
function applyBrand(b) {
  b = b || {}; const r = document.documentElement.style;
  const primary = b.primary || '#1f5fa8';
  r.setProperty('--brand', primary);
  r.setProperty('--brand-ink', lum(primary) > .45 ? '#111' : '#fff');
  r.setProperty('--brand-dark', b.dark || mix(primary, '#0b1a2a', .45));
  r.setProperty('--accent', b.accent || mix(primary, '#ffffff', .35));
  r.setProperty('--soft', mix(primary, '#ffffff', .85));
  r.setProperty('--chip', mix(primary, '#ffffff', .9));
  if (b.bg) r.setProperty('--bg', b.bg);
  document.querySelectorAll('[data-brand-logo]').forEach(img => { if (b.logo) { img.src = b.logo; img.hidden = false; } else img.hidden = true; });
  document.querySelectorAll('[data-brand-name]').forEach(el => { el.textContent = b.appName || el.dataset.brandName || HCM_CONFIG.appName; });
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = b.dark || mix(primary, '#0b1a2a', .45);
}
function features(biz, catalogue) {
  const f = {}; (catalogue || []).forEach(x => { f[x.key] = x.default_on; });
  Object.assign(f, (biz && biz.features) || {}); return f;
}
function parseLatLng(s) { const m = String(s).trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/); return m ? { lat: +m[1], lng: +m[2] } : null; }
async function geocode(address) {
  const ll = parseLatLng(address); if (ll) return Object.assign(ll, { label: address });
  const set = HCM.settings, key = (set.provider + '|' + address + '|' + set.region + '|' + set.country).toLowerCase();
  const G = geoCache(); if (G[key]) return G[key];
  const q = set.region && address.toLowerCase().indexOf(set.region.toLowerCase()) < 0 ? address + ', ' + set.region : address;
  let res = null;
  if (set.provider === 'google') {
    await loadGoogle();
    const g = new google.maps.Geocoder();
    const req = { address: q }; if (set.country) req.componentRestrictions = { country: set.country };
    const r = await g.geocode(req).catch(e => { throw new Error('Google geocoding failed: ' + (e.message || e.code)); });
    if (r.results && r.results[0]) { const p = r.results[0].geometry.location; res = { lat: p.lat(), lng: p.lng(), label: r.results[0].formatted_address }; }
  } else {
    let url = 'https://photon.komoot.io/api/?limit=5&lang=en&q=' + encodeURIComponent(q);
    if (HCM.bias) url += '&lat=' + HCM.bias[0] + '&lon=' + HCM.bias[1];
    const r = await fetch(url).then(x => { if (!x.ok) throw new Error('Address lookup service returned ' + x.status); return x.json(); });
    const fs = (r.features || []).filter(f => !set.country || (f.properties.countrycode || '').toUpperCase() === set.country.toUpperCase());
    if (fs[0]) { const p = fs[0].properties, c = fs[0].geometry.coordinates;
      res = { lat: c[1], lng: c[0], label: [p.housenumber && p.street ? p.housenumber + ' ' + p.street : (p.name || p.street), p.city || p.district || p.locality, p.state, p.postcode].filter(Boolean).join(', ') }; }
    await sleep(250);
  }
  if (res) { G[key] = res; try { localStorage.setItem('hcm-geo', JSON.stringify(G)); } catch (e) {} }
  return res;
}
async function ensureGeo(obj, addrField, progress) {
  if (obj.lat != null && obj.geoFor === obj[addrField]) return true;
  const g = await geocode(obj[addrField]);
  if (!g) { obj.lat = obj.lng = null; obj.geoFor = null; obj.geoLabel = ''; if (progress) progress(); return false; }
  obj.lat = g.lat; obj.lng = g.lng; obj.geoLabel = g.label; obj.geoFor = obj[addrField];
  if (progress) progress();
  return true;
}


/* ---------------- address autocomplete ---------------- */
let acToken = null;
async function suggest(q) {
  const set = HCM.settings;
  if (set.provider === 'google' && set.gkey) {
    await loadGoogle();
    const { AutocompleteSuggestion, AutocompleteSessionToken } = await google.maps.importLibrary('places');
    acToken = acToken || new AutocompleteSessionToken();
    const req = { input: q, sessionToken: acToken };
    if (set.country) req.includedRegionCodes = [set.country.toLowerCase()];
    const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
    return suggestions.filter(x => x.placePrediction).slice(0, 6).map(x => { const pp = x.placePrediction;
      return { main: pp.mainText ? pp.mainText.text : pp.text.text, sub: pp.secondaryText ? pp.secondaryText.text : '', label: pp.text.text, pred: pp }; });
  }
  let url = 'https://photon.komoot.io/api/?limit=8&lang=en&q=' + encodeURIComponent(q);
  if ((set.country || '').toUpperCase() === 'AU') url += '&bbox=112,-44.5,154.5,-9';
  if (HCM.bias) url += '&lat=' + HCM.bias[0] + '&lon=' + HCM.bias[1];
  const r = await fetch(url).then(x => x.json());
  return (r.features || []).filter(f => !set.country || (f.properties.countrycode || '').toUpperCase() === set.country.toUpperCase()).slice(0, 6).map(f => {
    const p = f.properties, c = f.geometry.coordinates;
    const main = p.housenumber && p.street ? p.housenumber + ' ' + p.street : (p.name || p.street || '');
    const sub = [p.district || p.locality || p.city, p.state, p.postcode].filter((v, i, a) => v && a.indexOf(v) === i).join(' ');
    return { main, sub, label: [main, sub].filter(Boolean).join(', '), lat: c[1], lng: c[0] };
  });
}
function attachAuto(input) {
  if (!input || input.dataset.ac) return; input.dataset.ac = 1;
  input.setAttribute('autocomplete', 'off'); input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
  const wrap = document.createElement('div'); wrap.className = 'ac'; input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
  const ul = document.createElement('ul'); ul.setAttribute('role', 'listbox'); ul.hidden = true; wrap.appendChild(ul);
  let items = [], sel = -1, timer = null, seq = 0;
  const close = () => { ul.hidden = true; sel = -1; input.setAttribute('aria-expanded', 'false'); };
  const show = () => {
    ul.innerHTML = items.map((it, i) => '<li role="option" data-i="' + i + '" aria-selected="' + (i === sel) + '">' + esc(it.main) + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</li>').join('');
    ul.hidden = !items.length; input.setAttribute('aria-expanded', String(!!items.length));
  };
  async function pick(i) {
    const it = items[i]; if (!it) return; close();
    input.value = it.label; delete input.dataset.lat;
    try {
      if (it.pred) { const place = it.pred.toPlace(); await place.fetchFields({ fields: ['location', 'formattedAddress'] }); acToken = null;
        input.value = place.formattedAddress || it.label; input.dataset.lat = place.location.lat(); input.dataset.lng = place.location.lng(); }
      else { input.dataset.lat = it.lat; input.dataset.lng = it.lng; }
      input.dataset.pick = input.value;
    } catch (e) {}
  }
  input.addEventListener('input', () => {
    clearTimeout(timer); const q = input.value.trim();
    if (q.length < 3 || parseLatLng(q)) { items = []; close(); return; }
    timer = setTimeout(async () => { const my = ++seq; try { const r = await suggest(q); if (my === seq) { items = r; sel = -1; show(); } } catch (e) { items = []; close(); } }, 300);
  });
  input.addEventListener('keydown', e => {
    if (ul.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; show(); }
    else if (e.key === 'Enter' && sel >= 0) { e.preventDefault(); pick(sel); }
    else if (e.key === 'Escape') { e.stopPropagation(); close(); }
  });
  ul.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
  input.addEventListener('blur', () => setTimeout(close, 150));
}
// When a suggestion was picked, use its exact location instead of looking the address up again.
function applyPick(input, obj, field) {
  if (input && input.dataset.pick && input.dataset.pick === input.value.trim() && input.dataset.lat) {
    obj.lat = +input.dataset.lat; obj.lng = +input.dataset.lng; obj.geoFor = obj[field]; obj.geoLabel = input.value.trim();
  }
}


/* ---------------- travel time matrix ---------------- */
async function buildMatrix(pts) {
  const n = pts.length;
  if (HCM.settings.provider === 'google') {
    await loadGoogle();
    const { RouteMatrix } = await google.maps.importLibrary('routes');
    const D = [...Array(n)].map(() => Array(n).fill(0)), K = [...Array(n)].map(() => Array(n).fill(0));
    const B = 25;
    for (let i = 0; i < n; i += B) for (let j = 0; j < n; j += B) {
      const o = pts.slice(i, i+B).map(p => ({ lat: p.lat, lng: p.lng })), d = pts.slice(j, j+B).map(p => ({ lat: p.lat, lng: p.lng }));
      const { matrix } = await RouteMatrix.computeRouteMatrix({ origins: o, destinations: d, travelMode: 'DRIVING', fields: ['durationMillis','distanceMeters','condition'] });
      matrix.rows.forEach((row, a) => row.items.forEach((it, b) => {
        const ok = it.condition === 'ROUTE_EXISTS';
        D[i+a][j+b] = ok ? (it.durationMillis || 0) / 1000 : 1e7; K[i+a][j+b] = ok ? (it.distanceMeters || 0) : 0;
      }));
    }
    for (let i = 0; i < n; i++) { D[i][i] = 0; K[i][i] = 0; }
    return { D, K };
  }
  if (n > 100) throw new Error('The free routing service handles up to 100 places at once (drivers plus stops). Split the day or use Google mode.');
  const coords = pts.map(p => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join(';');
  const r = await fetch('https://router.project-osrm.org/table/v1/driving/' + coords + '?annotations=duration,distance').then(x => x.json());
  if (r.code !== 'Ok') throw new Error('Routing service: ' + (r.message || r.code));
  const D = r.durations.map(row => row.map(v => v == null ? 1e7 : v)), K = r.distances.map(row => row.map(v => v == null ? 0 : v));
  return { D, K };
}
async function osrmLine(pts) {
  try {
    const coords = pts.map(p => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join(';');
    const r = await fetch('https://router.project-osrm.org/route/v1/driving/' + coords + '?overview=full&geometries=geojson').then(x => x.json());
    if (r.code === 'Ok') return r.routes[0].geometry.coordinates.map(c => [c[1], c[0]]);
  } catch (e) {}
  return null;
}

/* ---------------- maps (Leaflet free / Google with key) ---------------- */
let gPromise = null;
function loadGoogle() {
  if (window.google && google.maps && google.maps.importLibrary) return Promise.resolve();
  if (!HCM.settings.gkey) return Promise.reject(new Error('Add your Google Maps API key in Settings, or switch to the free map.'));
  if (gPromise) return gPromise;
  gPromise = new Promise((res, rej) => {
    window.__gmReady = () => res();
    window.gm_authFailure = () => { gPromise = null; toast('Google rejected the API key. Check it in Settings.', 6000); rej(new Error('Google API key rejected')); };
    const s = document.createElement('script');
    s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(HCM.settings.gkey) + '&v=weekly&loading=async&callback=__gmReady';
    s.onerror = () => { gPromise = null; rej(new Error('Could not load Google Maps.')); };
    document.head.appendChild(s);
  });
  return gPromise;
}
// Keyless street maps. OpenStreetMap's own tiles need the page to be on a website (they refuse
// pages opened from a file), so a file copy starts on Esri's street map; both are in the layer picker.
function addBase(m, simple) {
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' });
  const esri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles &copy; Esri, HERE, Garmin, OpenStreetMap contributors' });
  (location.protocol === 'file:' ? esri : osm).addTo(m);
  if (!simple) L.control.layers({ 'Street map (Esri)': esri, 'OpenStreetMap': osm }, null, { position: 'topright' }).addTo(m);
}
function pinHtml(color, text, home) { return home ? '<div class="home" style="background:' + color + '">' + esc(text) + '</div>' : '<div class="pin" style="background:' + color + '"><span>' + esc(text) + '</span></div>'; }
function makeMap(el) {
  let api = null, layers = [], bounds = [];
  async function init() {
    if (HCM.settings.provider === 'google' && HCM.settings.gkey) {
      try {
        await loadGoogle();
        const m = new google.maps.Map(el, { center: { lat: -33.87, lng: 151.21 }, zoom: 10, mapTypeControl: false, streetViewControl: false });
        api = { kind: 'google', m };
        return;
      } catch (e) { toast(e.message + ' Showing the free map.', 5000); }
    }
    const m = L.map(el, { zoomControl: true }).setView([-33.87, 151.21], 10);
    addBase(m);
    api = { kind: 'leaflet', m };
  }
  const ready = init();
  return {
    ready,
    clear() { layers.forEach(l => api.kind === 'leaflet' ? l.remove() : l.setMap(null)); layers = []; bounds = []; },
    marker(p, color, text, popup, home) {
      bounds.push([p.lat, p.lng]);
      if (api.kind === 'leaflet') {
        const mk = L.marker([p.lat, p.lng], { icon: L.divIcon({ html: pinHtml(color, text, home), className: '', iconSize: [30, 30], iconAnchor: home ? [15, 15] : [14, 30] }) }).addTo(api.m);
        if (popup) mk.bindPopup(popup); layers.push(mk);
      } else {
        const mk = new google.maps.Marker({ map: api.m, position: p, label: { text: String(text), color: '#fff', fontWeight: '700' },
          icon: { path: home ? 'M -10,-10 10,-10 10,10 -10,10 z' : google.maps.SymbolPath.CIRCLE, scale: home ? 1.2 : 13, fillColor: color, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } });
        if (popup) { const iw = new google.maps.InfoWindow({ content: popup }); mk.addListener('click', () => iw.open({ map: api.m, anchor: mk })); }
        layers.push(mk);
      }
    },
    line(coords, color, dashed) {
      if (api.kind === 'leaflet') layers.push(L.polyline(coords, { color, weight: 4, opacity: .85, dashArray: dashed ? '6 8' : null }).addTo(api.m));
      else layers.push(new google.maps.Polyline({ map: api.m, path: coords.map(c => ({ lat: c[0], lng: c[1] })), strokeColor: color, strokeWeight: 4, strokeOpacity: dashed ? 0 : .85,
        icons: dashed ? [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, scale: 3 }, offset: '0', repeat: '14px' }] : null }));
    },
    fit() {
      if (!bounds.length) return;
      if (api.kind === 'leaflet') { api.m.invalidateSize(); api.m.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 }); }
      else { const b = new google.maps.LatLngBounds(); bounds.forEach(x => b.extend({ lat: x[0], lng: x[1] })); api.m.fitBounds(b, 40); }
    },
    resize() { if (api && api.kind === 'leaflet') api.m.invalidateSize(); },
    get kind() { return api && api.kind; }
  };
}


/* ---------------- modals ---------------- */
function modal(html, onReady) {
  const m = document.createElement('div'); m.className = 'modal'; m.innerHTML = '<div role="dialog" aria-modal="true">' + html + '</div>';
  m.addEventListener('click', e => { if (e.target === m || e.target.dataset.close != null) m.remove(); });
  document.body.appendChild(m); const f = m.querySelector('input,textarea,select'); if (f) f.focus();
  if (onReady) onReady(m); return m;
}

let xlsxP = null;
function loadXLSX() {
  if (window.XLSX) return Promise.resolve();
  return xlsxP = xlsxP || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = res; s.onerror = () => { xlsxP = null; rej(new Error('Could not load the Excel reader. Save the sheet as CSV and import that.')); }; document.head.appendChild(s); });
}

function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const csvCell = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);


/* ---------- business words (white label): e.g. Driver -> Inspector, Stop -> Claim ---------- */
function applyTerms(terms) {
  const P = (terms && terms.person || 'Driver').trim(), J = (terms && terms.job || 'Stop').trim();
  if (/^driver$/i.test(P) && /^stop$/i.test(J)) return;
  const pl = w => /s$/i.test(w) ? w + 'es' : (/y$/i.test(w) && !/[aeiou]y$/i.test(w) ? w.slice(0, -1) + 'ies' : w + 's');
  const map = { Driver: P, Drivers: pl(P), Stop: J, Stops: pl(J) };
  Object.keys(map).forEach(k => { map[k.toLowerCase()] = map[k].toLowerCase(); });
  const re = /\b(Drivers?|drivers?|Stops?|stops?)\b(?![.\/=?&-]\w)/g, fix = s => s.replace(re, m => map[m] || m);
  const walk = root => {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n; while ((n = tw.nextNode())) { if (n.parentNode && /^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName)) continue; const v = fix(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
    (root.querySelectorAll ? root.querySelectorAll('[placeholder],[aria-label],[title]') : []).forEach(el => ['placeholder', 'aria-label', 'title'].forEach(a => { const v = el.getAttribute(a); if (v && fix(v) !== v) el.setAttribute(a, fix(v)); }));
  };
  walk(document.body); document.title = fix(document.title);
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 3) { const v = fix(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } else if (n.nodeType === 1) walk(n); })))
    .observe(document.body, { childList: true, subtree: true });
}

/* Find an address; if the full address isn't found, fall back to the suburb (marked approx). */
async function geocodeLoose(address) {
  const g = await geocode(address); if (g) return g;
  const clean = Core.cleanAddress(address).address;
  if (clean !== address) { const g2 = await geocode(clean); if (g2) return g2; }
  const parts = clean.split(/\s*,\s*/);
  for (let i = 1; i < parts.length - 1; i++) { const g3 = await geocode(parts.slice(i).join(', ')); if (g3) return Object.assign({}, g3, { approx: true }); }
  return null;
}
