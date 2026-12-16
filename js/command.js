/* Command Centre: for the app's creator only. Activate businesses, switch features, white-label branding. */
{
let list = [], catalogue = [], filter = 'pending';
const must = r => { if (r.error) throw r.error; return r.data; };
const fail = e => { console.error(e); toast(e.message || String(e), 6000); };
const appBase = () => location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '');

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace('index.html'); return; }
  const prof = must(await sb.from('profiles').select('role').eq('user_id', session.user.id).maybeSingle());
  if (!prof || prof.role !== 'creator') { location.replace('index.html'); return; }
  $('#who').textContent = session.user.email;
  await load(); bind(); render();
}
async function load() { news = must(await sb.from('announcements').select('*').order('created_at', { ascending: false })) || []; [list, catalogue] = await Promise.all([sb.rpc('cc_overview').then(must), sb.from('features').select('*').order('sort').then(must)]); }

function render() {
  const counts = { pending: 0, active: 0, suspended: 0 }; list.forEach(b => counts[b.status]++);
  const shown = list.filter(b => filter === 'all' || b.status === filter);
  $('#main').innerHTML =
    '<div class="card"><div class="row between"><div><h3>Registration link</h3><p class="muted" style="margin:4px 0 0">Send this to a business so it can register. You activate them here afterwards.</p></div>' +
    '<div class="row"><input readonly value="' + esc(appBase() + 'index.html#register') + '" style="width:min(420px,70vw)" id="regLink"><button id="copyReg">Copy</button><button class="pri" id="emailReg">Email it</button></div></div></div>' +
    '<div class="card" id="supportCard"><h3>Support view</h3><p class="muted" style="margin:4px 0 8px">Open a client\'s admin exactly as they see it, to help them or try things. View only unless you turn on changes.</p>' +
    (list.length ? '<div class="row"><select id="svBiz" aria-label="Client">' + list.filter(b => b.status !== 'pending').concat(list.filter(b => b.status === 'pending'))
      .map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + (b.status !== 'active' ? ' (' + ({ pending: 'waiting', suspended: 'paused' }[b.status]) + ')' : '') + '</option>').join('') +
      '</select><button class="pri" id="svView">Open as they see it</button><button id="svEditBtn">Open with changes allowed</button></div>' : '<p class="muted">No businesses yet.</p>') + '</div>' +
    '<div class="row between" style="margin:18px 0 10px"><h2 style="margin:0">Businesses</h2><div class="row" role="group" aria-label="Filter">' +
    [['pending', 'Waiting (' + counts.pending + ')'], ['active', 'Active (' + counts.active + ')'], ['suspended', 'Paused (' + counts.suspended + ')'], ['all', 'All (' + list.length + ')']]
      .map(([k, l]) => '<button class="sm' + (filter === k ? ' pri' : '') + '" data-filter="' + k + '">' + l + '</button>').join('') + '</div></div>' +
    (shown.length ? '<div class="grid2">' + shown.map(card).join('') + '</div>' : '<p class="muted">Nothing here.</p>') +
    '<div class="row between" style="margin:26px 0 10px"><h2 style="margin:0">What\'s new</h2><button class="sm pri" id="addNews">New announcement</button></div>' +
    '<p class="muted">Short notes your clients see at the top of their admin page until they tap "Got it". Use them to tell clients about new features.</p>' +
    (news.length ? '<div class="card"><table><thead><tr><th>Announcement</th><th>Who sees it</th><th>Showing</th><th></th></tr></thead><tbody>' + news.map((n, i) =>
      '<tr><td><b>' + esc(n.title) + '</b><div class="muted">' + esc(n.body) + '</div><div class="muted" style="font-size:12px">' + esc(new Date(n.created_at).toLocaleDateString('en-AU')) + '</div></td><td>' +
      (n.audience ? esc(n.audience.map(id => (list.find(b => b.id === id) || {}).name || 'removed business').join(', ')) : 'All clients') + '</td>' +
      '<td><label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" data-newson="' + i + '"' + (n.active ? ' checked' : '') + '> ' + (n.active ? 'On' : 'Off') + '</label></td>' +
      '<td class="row" style="flex-wrap:nowrap"><button class="sm" data-newsedit="' + i + '">Edit</button><button class="sm danger" data-newsdel="' + i + '">Delete</button></td></tr>').join('') + '</tbody></table></div>'
      : '<p class="muted">No announcements yet.</p>') +
    '<div class="row between" style="margin:26px 0 10px"><h2 style="margin:0">Features</h2><button class="sm" id="addFeature">Add feature switch</button></div>' +
    '<p class="muted">Default on means new and existing businesses get it unless you turn it off for them.</p><div class="card"><table><thead><tr><th>Feature</th><th>Default</th><th>Businesses with it on</th></tr></thead><tbody>' +
    catalogue.map((f, i) => { const on = list.filter(b => featOn(b, f)).length;
      return '<tr><td><b>' + esc(f.name) + '</b><div class="muted">' + esc(f.description) + '</div></td><td><label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" data-default="' + i + '"' + (f.default_on ? ' checked' : '') + '> On</label></td><td>' + on + ' of ' + list.length + '</td></tr>'; }).join('') + '</tbody></table></div>';
}
const featOn = (b, f) => (b.features && f.key in b.features) ? !!b.features[f.key] : f.default_on;
function card(b) {
  const br = b.branding || {}, i = list.indexOf(b);
  return '<div class="card"><div class="row between"><div class="row">' + (br.logo ? '<img src="' + esc(br.logo) + '" alt="" style="height:32px;max-width:90px;object-fit:contain">' : '<span class="swatch" style="background:' + esc(br.primary || '#1f5fa8') + '"></span>') +
    '<h3>' + esc(b.name) + '</h3></div><span class="chip ' + b.status + '">' + ({ pending: 'Waiting', active: 'Active', suspended: 'Paused' }[b.status]) + '</span></div>' +
    '<p class="muted" style="margin:6px 0">' + esc(b.contact_name || '') + (b.contact_email ? ' · ' + esc(b.contact_email) : '') + (b.phone ? ' · ' + esc(b.phone) : '') + '<br>Registered ' + esc(new Date(b.created_at).toLocaleDateString('en-AU')) +
    (b.activated_at ? ' · activated ' + esc(new Date(b.activated_at).toLocaleDateString('en-AU')) : '') + '</p>' +
    '<p class="muted" style="margin:0 0 8px">' + b.drivers + ' drivers · ' + b.stops_30d + ' stops in 30 days (' + b.done_30d + ' done)</p>' +
    '<div class="row">' + (b.status !== 'active' ? '<button class="sm pri" data-act="' + i + '">Activate</button>' : '<button class="sm" data-email="' + i + '">Activation email</button>') +
    (b.status === 'active' ? '<a class="btn sm" href="admin.html?as=' + esc(b.id) + '">View as them</a>' : '') + '<button class="sm" data-brand="' + i + '">Branding</button><button class="sm" data-feat="' + i + '">Features</button>' +
    (b.status === 'active' ? '<button class="sm danger" data-pause="' + i + '">Pause</button>' : '') + '</div></div>';
}

/* ---------- activation email ---------- */
function emailText(b) {
  const name = (b.branding && b.branding.appName) || 'HCM Routes';
  return { subject: name + ': your account is active',
    body: 'Hi ' + (b.contact_name || 'there') + ',\n\nGood news: ' + b.name + ' is now active on ' + name + '.\n\nSign in with your email and password here:\n' + appBase() + 'index.html\n\n' +
      'To get started:\n1. Add your drivers and their home addresses.\n2. Import your stops from the Excel template.\n3. Press "Assign drivers and optimise routes", then send each driver their link.\n\nRegards,\nHCM' };
}
function emailModal(b) {
  composeEmail('Activation email for ' + b.name, b.contact_email || '', emailText(b));
}
function composeEmail(title, to, t) {
  modal('<h2>' + esc(title) + '</h2><label for="eTo">To (any email address, separate several with commas)</label><input id="eTo" type="email" multiple value="' + esc(to) + '">' +
    '<label for="eSub">Subject</label><input id="eSub" value="' + esc(t.subject) + '">' +
    '<label for="eBody">Message</label><textarea id="eBody" style="min-height:220px">' + esc(t.body) + '</textarea>' +
    '<div class="row" style="margin-top:10px">' + (HCM_CONFIG.emailFunction ? '<button class="pri" id="eSend">Send email</button>' : '') + '<a class="btn' + (HCM_CONFIG.emailFunction ? '' : ' pri') + '" id="eMail" href="#">Open in my email</a><button id="eCopy">Copy message</button><button data-close>Close</button></div>' +
    '<p class="muted">Opens a ready-written email in your own email app, so you can send it to anyone.</p>', m => {
    const q = s => m.querySelector(s), b = { contact_email: '' };
    const sync = () => { q('#eMail').href = 'mailto:' + encodeURIComponent(q('#eTo').value.trim()).replace(/%2C/gi, ',').replace(/%40/g, '@').replace(/%20/g, '') + '?subject=' + encodeURIComponent(q('#eSub').value) + '&body=' + encodeURIComponent(q('#eBody').value); t = { subject: q('#eSub').value, body: q('#eBody').value }; b.contact_email = q('#eTo').value.trim(); };
    ['#eTo', '#eSub', '#eBody'].forEach(s => q(s).addEventListener('input', sync)); sync();
    m.querySelector('#eCopy').onclick = async () => { try { await navigator.clipboard.writeText(t.body); toast('Copied'); } catch (e) { m.querySelector('#eBody').select(); document.execCommand('copy'); toast('Copied'); } };
    const s = m.querySelector('#eSend'); if (s) s.onclick = async () => { s.disabled = true;
      const r = await sb.functions.invoke(HCM_CONFIG.emailFunction, { body: { to: b.contact_email, subject: t.subject, text: t.body } });
      if (r.error) { s.disabled = false; return toast('Email not sent: ' + r.error.message, 6000); } toast('Email sent to ' + b.contact_email); m.remove(); };
  });
}

/* ---------- features per business ---------- */
function featModal(b) {
  modal('<h2>Features for ' + esc(b.name) + '</h2>' + catalogue.map((f, i) => '<label style="display:flex;gap:10px;align-items:flex-start;color:var(--ink);margin:12px 0"><input type="checkbox" data-f="' + i + '"' + (featOn(b, f) ? ' checked' : '') + '><span><b>' + esc(f.name) + '</b><br><span class="muted">' + esc(f.description) + '</span></span></label>').join('') +
    '<div class="row"><button class="pri" id="fSave">Save</button><button data-close>Cancel</button></div>', m => {
    m.querySelector('#fSave').onclick = async () => {
      const f = {}; m.querySelectorAll('[data-f]').forEach(c => { f[catalogue[+c.dataset.f].key] = c.checked; });
      try { must(await sb.rpc('cc_set_business', { p_id: b.id, p_status: null, p_features: f })); m.remove(); await load(); render(); toast('Features saved'); } catch (e) { fail(e); }
    };
  });
}
function addFeatureModal() {
  modal('<h2>Add a feature switch</h2><p class="muted">Add a switch here when a new feature is ready in the app, so you can turn it on per business.</p>' +
    '<label for="nfName">Name</label><input id="nfName"><label for="nfKey">Key (used in the app\'s code)</label><input id="nfKey" placeholder="e.g. photo_upload">' +
    '<label for="nfDesc">Description</label><input id="nfDesc"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="nfOn"> On by default</label>' +
    '<div class="row"><button class="pri" id="nfSave">Add</button><button data-close>Cancel</button></div>', m => {
    const n = m.querySelector('#nfName'), k = m.querySelector('#nfKey');
    n.oninput = () => { if (!k.dataset.edited) k.value = n.value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); };
    k.oninput = () => { k.dataset.edited = 1; };
    m.querySelector('#nfSave').onclick = async () => {
      if (!n.value.trim() || !k.value.trim()) return toast('Name and key are needed');
      try { must(await sb.from('features').insert({ key: k.value.trim(), name: n.value.trim(), description: m.querySelector('#nfDesc').value.trim(), default_on: m.querySelector('#nfOn').checked, sort: (catalogue.length + 1) * 10 }));
        m.remove(); await load(); render(); } catch (e) { fail(e); }
    };
  });
}

/* ---------- branding ---------- */
const NAMED = { navy: '#1b3a6b', blue: '#1f5fa8', sky: '#3d9be9', teal: '#0f8b8d', aqua: '#1fb5c4', green: '#2f8f46', emerald: '#139a74', lime: '#7cb518', olive: '#6b7a2a', yellow: '#e0b100', gold: '#c9a227', orange: '#e8590c', amber: '#f08c00', red: '#c92a2a', crimson: '#b0103a', maroon: '#7a1f2b', pink: '#d6336c', magenta: '#ae3ec9', purple: '#6f42c1', violet: '#7048e8', lavender: '#9775fa', brown: '#8b5a2b', tan: '#b08a5a', grey: '#5c6b7a', gray: '#5c6b7a', silver: '#8a96a3', charcoal: '#343a40', black: '#1c1c1c', slate: '#475569' };
const MOODS = { calm: ['teal', 'sky'], trust: ['navy', 'sky'], corporate: ['navy', 'silver'], professional: ['navy', 'sky'], energetic: ['orange', 'navy'], energy: ['orange', 'charcoal'], luxury: ['black', 'gold'], premium: ['charcoal', 'gold'], eco: ['green', 'lime'], nature: ['green', 'tan'], fresh: ['teal', 'lime'], warm: ['orange', 'brown'], friendly: ['sky', 'amber'], bold: ['crimson', 'charcoal'], sporty: ['red', 'navy'], modern: ['slate', 'aqua'], automotive: ['charcoal', 'red'], ocean: ['navy', 'aqua'], sunset: ['orange', 'magenta'], earthy: ['brown', 'olive'], playful: ['violet', 'amber'], safe: ['blue', 'green'], fast: ['red', 'charcoal'] };
function paletteFrom(text) {
  const words = String(text || '').toLowerCase().match(/[a-z]+/g) || [], picks = [];
  words.forEach(w => { if (NAMED[w]) picks.push(NAMED[w]); else if (MOODS[w]) MOODS[w].forEach(c => picks.push(NAMED[c])); });
  if (!picks.length) { let h = 0; for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) >>> 0; const hue = h % 360;
    picks.push(hsl(hue, 60, 38), hsl((hue + 30) % 360, 70, 55)); }
  let primary = picks[0], accent = picks.find(c => c !== primary) || mix(primary, '#ffffff', .35);
  if (lum(primary) > .35) { primary = mix(primary, '#000000', .35); }
  return { primary, accent, bg: mix(primary, '#f3f5f8', .93) };
}
function hsl(h, s, l) { s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join(''); }
function initials(name) { const w = String(name).trim().split(/\s+/).filter(x => /[A-Za-z0-9]/.test(x)); return ((w[0] || 'H')[0] + (w[1] ? w[1][0] : (w[0] || '').slice(1, 2))).toUpperCase(); }
function logoSvg(name, primary, accent, style) {
  const ini = esc(initials(name)), nm = esc(String(name).slice(0, 26));
  const mark = style === 'circle' ? '<circle cx="48" cy="48" r="40" fill="' + primary + '"/><path d="M20 66 Q48 46 76 66" stroke="' + accent + '" stroke-width="5" fill="none" stroke-linecap="round"/>'
    : style === 'road' ? '<rect x="8" y="8" width="80" height="80" rx="20" fill="' + primary + '"/><path d="M30 80 L44 16 M66 80 L52 16" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".5"/><path d="M48 70 v-8 M48 52 v-8 M48 34 v-8" stroke="' + accent + '" stroke-width="4" stroke-linecap="round"/>'
    : '<rect x="8" y="8" width="80" height="80" rx="18" fill="' + primary + '"/><rect x="8" y="70" width="80" height="18" rx="0" fill="' + accent + '" opacity=".9"/><rect x="8" y="8" width="80" height="80" rx="18" fill="none" stroke="' + primary + '" stroke-width="2"/>';
  const txt = style === 'road' ? '' : '<text x="48" y="' + (style === 'circle' ? 56 : 54) + '" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="30" fill="#fff">' + ini + '</text>';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="96" viewBox="0 0 420 96">' + mark + txt +
    '<text x="106" y="60" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="' + (nm.length > 18 ? 24 : 30) + '" fill="' + primary + '">' + nm + '</text></svg>';
}
function brandModal(b) {
  const br = Object.assign({ appName: b.name, primary: '#1f5fa8', accent: '#5aa0e6', bg: '#eef1f5', logo: '' }, b.branding || {});
  let pendingSvg = null, pendingFile = null;
  modal('<h2>Branding for ' + esc(b.name) + '</h2>' +
    '<label for="bName">Business name</label><input id="bName" value="' + esc(b.name) + '">' +
    '<label for="bApp">App name shown to this business and its drivers</label><input id="bApp" value="' + esc(br.appName) + '">' +
    '<h3 style="margin-top:16px">Words used</h3><div class="row"><div class="grow"><label for="bPerson">People who do the visits</label><input id="bPerson" list="personOpts" value="' + esc((br.terms && br.terms.person) || 'Driver') + '"></div><div class="grow"><label for="bJob">Each visit is a</label><input id="bJob" list="jobOpts" value="' + esc((br.terms && br.terms.job) || 'Stop') + '"></div></div>' +
    '<datalist id="personOpts"><option>Driver</option><option>Inspector</option><option>Assessor</option><option>Technician</option></datalist><datalist id="jobOpts"><option>Stop</option><option>Claim</option><option>Job</option><option>Inspection</option></datalist>' +
    '<p class="muted">Shown everywhere in this business\'s admin and on its driver pages, e.g. Inspector and Claim.</p>' +
    '<h3 style="margin-top:16px">Colours</h3><div class="row"><input id="bPrompt" class="grow" placeholder="Describe it, e.g. “navy and gold, premium”"><button id="bGen">Generate colours</button></div>' +
    '<div class="row" style="margin-top:8px"><label class="row" style="margin:0">Main <input type="color" id="bPri" value="' + esc(br.primary) + '"></label><label class="row" style="margin:0">Accent <input type="color" id="bAcc" value="' + esc(br.accent) + '"></label><label class="row" style="margin:0">Background <input type="color" id="bBg" value="' + esc(br.bg) + '"></label></div>' +
    '<h3 style="margin-top:16px">Logo</h3><div class="row"><button id="bUp">Upload logo</button><button id="bLogoGen">Generate logo</button><button id="bLogoStyle" class="sm">Try another style</button><button id="bLogoRm" class="sm">Remove logo</button></div><input type="file" id="bFile" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden>' +
    '<p class="muted">PNG, JPG, SVG or WebP up to 1 MB. A wide logo works best.</p>' +
    '<h3 style="margin-top:12px">Preview</h3><div class="preview" id="bPrev"></div>' +
    '<div class="row" style="margin-top:14px"><button class="pri" id="bSave">Save branding</button><button data-close>Cancel</button></div>', m => {
    const q = s => m.querySelector(s); let logo = br.logo, styleI = 0; const styles = ['square', 'circle', 'road'];
    function prev() {
      const p = q('#bPri').value, a = q('#bAcc').value, bg = q('#bBg').value, dark = mix(p, '#0b1a2a', .45);
      q('#bPrev').innerHTML = '<div class="bar" style="background:' + dark + '">' + (logo ? '<img src="' + esc(logo) + '" alt="">' : '') + '<b>' + esc(q('#bApp').value || b.name) + '</b></div>' +
        '<div style="background:' + bg + ';padding:12px"><div style="background:#fff;border-radius:10px;padding:10px;border:2px solid ' + p + '"><span class="muted">' + esc(q('#bJob').value || 'Stop') + ' 1 of 8</span><div style="font:700 26px Plus Jakarta Sans,sans-serif;color:' + dark + '">ABC123</div>' +
        '<div class="row" style="margin-top:8px"><span class="btn sm" style="background:' + p + ';color:' + (lum(p) > .45 ? '#111' : '#fff') + ';border-color:' + p + '">Navigate</span><span class="btn sm" style="background:' + dark + ';color:#fff">Complete</span><span class="chip" style="background:' + mix(a, '#fff', .75) + '">Accent ' + esc(a) + '</span></div></div></div>';
    }
    ['#bPri', '#bAcc', '#bBg', '#bApp', '#bJob'].forEach(s => q(s).addEventListener('input', prev));
    q('#bGen').onclick = () => { const p = paletteFrom(q('#bPrompt').value || q('#bName').value); q('#bPri').value = p.primary; q('#bAcc').value = p.accent; q('#bBg').value = p.bg; prev(); };
    const gen = () => { pendingSvg = logoSvg(q('#bApp').value || q('#bName').value, q('#bPri').value, q('#bAcc').value, styles[styleI]); pendingFile = null; logo = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(pendingSvg); prev(); };
    q('#bLogoGen').onclick = gen; q('#bLogoStyle').onclick = () => { styleI = (styleI + 1) % styles.length; gen(); };
    q('#bLogoRm').onclick = () => { logo = ''; pendingSvg = pendingFile = null; prev(); };
    q('#bUp').onclick = () => q('#bFile').click();
    q('#bFile').onchange = e => { const f = e.target.files[0]; if (!f) return; if (f.size > 1048576) return toast('That logo is over 1 MB.'); pendingFile = f; pendingSvg = null; logo = URL.createObjectURL(f); prev(); };
    q('#bSave').onclick = async () => {
      const btn = q('#bSave'); btn.disabled = true;
      try {
        let url = logo;
        if (pendingSvg || pendingFile) {
          const ext = pendingSvg ? 'svg' : (pendingFile.name.split('.').pop() || 'png').toLowerCase(), path = b.id + '/logo-' + Date.now() + '.' + ext;
          const blob = pendingSvg ? new Blob([pendingSvg], { type: 'image/svg+xml' }) : pendingFile;
          must(await sb.storage.from('logos').upload(path, blob, { upsert: true, contentType: blob.type }));
          url = sb.storage.from('logos').getPublicUrl(path).data.publicUrl;
        }
        const branding = { terms: { person: q('#bPerson').value.trim() || 'Driver', job: q('#bJob').value.trim() || 'Stop' }, appName: q('#bApp').value.trim() || q('#bName').value.trim(), primary: q('#bPri').value, accent: q('#bAcc').value, bg: q('#bBg').value, logo: url || '' };
        must(await sb.rpc('cc_set_business', { p_id: b.id, p_status: null, p_features: null, p_branding: branding, p_name: q('#bName').value.trim() }));
        m.remove(); await load(); render(); toast('Branding saved');
      } catch (e) { btn.disabled = false; fail(e); }
    };
    prev();
  });
}

let news = [];
function editNews(i) {
  const n = i == null ? { title: '', body: '', audience: null, active: true } : news[i];
  const live = list.filter(b => b.status !== 'pending');
  modal('<h2>' + (i == null ? 'New announcement' : 'Edit announcement') + '</h2><label for="nT">Headline</label><input id="nT" maxlength="120" value="' + esc(n.title) + '" placeholder="e.g. Routes now update by themselves during the day">' +
    '<label for="nB">Details (optional)</label><textarea id="nB" rows="4" maxlength="600">' + esc(n.body) + '</textarea>' +
    '<label>Who sees it</label><label style="display:flex;gap:8px;align-items:center"><input type="radio" name="nA" value="all"' + (n.audience ? '' : ' checked') + '> All clients</label>' +
    '<label style="display:flex;gap:8px;align-items:center"><input type="radio" name="nA" value="some"' + (n.audience ? ' checked' : '') + '> Only these clients:</label>' +
    '<div id="nSome" style="margin-left:24px">' + live.map(b => '<label style="display:flex;gap:8px;align-items:center;margin:2px 0"><input type="checkbox" value="' + esc(b.id) + '"' + (n.audience && n.audience.includes(b.id) ? ' checked' : '') + '> ' + esc(b.name) + '</label>').join('') + '</div>' +
    '<label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="nOn"' + (n.active ? ' checked' : '') + '> Show it now</label>' +
    '<p class="muted" id="nMsg"></p><div class="row"><button class="pri" id="nSave">Save</button><button data-close>Cancel</button></div>', m => {
    m.querySelector('#nSave').onclick = async () => {
      const title = m.querySelector('#nT').value.trim(), body = m.querySelector('#nB').value.trim();
      const some = m.querySelector('input[name=nA]:checked').value === 'some';
      const aud = some ? [...m.querySelectorAll('#nSome input:checked')].map(x => x.value) : null;
      if (!title) return m.querySelector('#nMsg').textContent = 'Add a headline.';
      if (some && !aud.length) return m.querySelector('#nMsg').textContent = 'Tick at least one client, or choose All clients.';
      const row = { title, body, audience: aud, active: m.querySelector('#nOn').checked };
      try { if (n.id) must(await sb.from('announcements').update(row).eq('id', n.id)); else must(await sb.from('announcements').insert(row));
        m.remove(); await load(); render(); toast(row.active ? 'Saved. Clients see it next time they open their admin page.' : 'Saved, switched off.'); }
      catch (e) { m.querySelector('#nMsg').textContent = e.message; }
    };
  });
}
function bind() {
  $('#main').addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
    try {
      if (t.id === 'addNews') return editNews(null);
      if (d.newsedit != null) return editNews(+d.newsedit);
      if (d.newsdel != null) { if (!d.sure) { d.sure = 1; t.textContent = 'Tap again to delete'; return; } try { must(await sb.from('announcements').delete().eq('id', news[+d.newsdel].id)); await load(); render(); } catch (err) { fail(err); } return; }
      if (t.id === 'svView' || t.id === 'svEditBtn') { location.href = 'admin.html?as=' + encodeURIComponent($('#svBiz').value) + (t.id === 'svEditBtn' ? '&edit=1' : ''); return; }
      if (t.id === 'copyReg') { try { await navigator.clipboard.writeText($('#regLink').value); } catch (err) { $('#regLink').select(); document.execCommand('copy'); } toast('Registration link copied'); }
      else if (d.filter) { filter = d.filter; render(); }
      else if (t.id === 'emailReg') composeEmail('Invite a business', '', { subject: 'Register for HCM Routes', body: 'Hi,\n\nYou\'re invited to use HCM Routes to plan and send your inspection routes.\n\nRegister your business here:\n' + appBase() + 'index.html#register\n\nOnce you register, we\'ll activate your account and email you.\n\nRegards,\nHCM' });
      else if (d.act != null) { const b = list[+d.act]; must(await sb.rpc('cc_set_business', { p_id: b.id, p_status: 'active', p_features: null })); await load(); render(); emailModal(list.find(x => x.id === b.id)); }
      else if (d.email != null) emailModal(list[+d.email]);
      else if (d.pause != null) { if (d.sure) { must(await sb.rpc('cc_set_business', { p_id: list[+d.pause].id, p_status: 'suspended', p_features: null })); await load(); render(); toast('Paused. The business and its driver links are blocked until you activate it again.'); } else { d.sure = 1; t.textContent = 'Tap again to pause'; } }
      else if (d.feat != null) featModal(list[+d.feat]);
      else if (d.brand != null) brandModal(list[+d.brand]);
      else if (t.id === 'addFeature') addFeatureModal();
    } catch (err) { fail(err); }
  });
  $('#main').addEventListener('change', async e => {
    const ni = e.target.dataset.newson;
    if (ni != null) { try { must(await sb.from('announcements').update({ active: e.target.checked }).eq('id', news[+ni].id)); await load(); render(); toast(e.target.checked ? 'Showing to clients.' : 'Hidden from clients.'); } catch (err) { fail(err); } return; }
    const i = e.target.dataset.default; if (i == null) return;
    try { must(await sb.from('features').update({ default_on: e.target.checked }).eq('key', catalogue[+i].key)); await load(); render(); } catch (err) { fail(err); }
  });
  $('#signOut').onclick = async () => { await sb.auth.signOut(); location.replace('index.html'); };
  $('#reloadBtn').onclick = async () => { await load(); render(); };
}
boot().catch(e => { $('#main').innerHTML = '<p class="warn">Could not load: ' + esc(e.message) + '</p>'; });
}
