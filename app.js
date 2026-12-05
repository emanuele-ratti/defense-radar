const VAPID_PUBLIC = 'BLX6JG6a659Ajjsk6tJO6PpnvrSSJzToFzBFVdU-xTTC2yqdHYTZA4TKIZ9mXofezCumlPyXJsSSURz0aIGxwcQ';
// owner/repo ricavati dall'indirizzo GitHub Pages (tuonome.github.io/defense-radar)
const REPO = location.hostname.endsWith('github.io')
  ? `${location.hostname.split('.')[0]}/${location.pathname.split('/')[1]}` : 'TUONOME/defense-radar';
const REFRESH_MS = 60 * 1000;      // ricarica notizie ogni minuto
const BEAT_MS = 3 * 60 * 1000;      // stato controlli da GitHub ogni 3' (limite API: 60/ora)
const EV = { contract: 'Appalto', innovation: 'Innovazione', funding: 'Round', 'm&a': 'M&A', partnership: 'Partnership', test: 'Test', delivery: 'Consegna', other: 'Altro' };
const MODES = { listed: 'Quotate', startup: 'Startup', all: 'Tutte' };
const st = { view: 'news', mode: 'listed', tags: new Set(), q: '', ev: '' };
let news = [], sources = { sources: [] }, srcName = {}, known = null, beat = null, beatAt = 0;
const key = n => n.published || `${n.date}T00:00:00.000Z`;
const localDay = n => n.published ? new Date(n.published).toLocaleDateString('sv-SE') : n.date;
const hhmm = iso => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

const $ = id => document.getElementById(id);
const h = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const isListed = n => n.companies?.some(c => c.listed);
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { } };
const lastVisit = store('lastVisit') || new Date().toISOString();
const time = iso => new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function chips(el, items, isOn, onClick) {
  el.innerHTML = items.map(([k, v]) => `<button class="chip${isOn(k) ? ' on' : ''}" data-k="${h(k)}">${h(v)}</button>`).join('');
  el.onclick = e => { const k = e.target.dataset?.k; if (k) { onClick(k); render(); } };
}

function renderNews() {
  const q = st.q.toLowerCase();
  const rows = news.filter(n =>
    (st.mode === 'all' || (st.mode === 'listed' ? isListed(n) : n.startup)) &&
    (!st.ev || n.event === st.ev) &&
    [...st.tags].every(t => n.tags?.includes(t)) &&
    (!q || JSON.stringify([n.title, n.summary, n.companies, n.tags]).toLowerCase().includes(q)));
  $('count').textContent = `${rows.length} notizie`;
  chips($('modes'), Object.entries(MODES), k => st.mode === k, k => st.mode = k);
  const tagCount = {};
  news.forEach(n => n.tags?.forEach(t => tagCount[t] = (tagCount[t] || 0) + 1));
  chips($('tags'), Object.keys(tagCount).sort((a, b) => tagCount[b] - tagCount[a]).map(t => [t, `#${t}`]),
    k => st.tags.has(k), k => st.tags.has(k) ? st.tags.delete(k) : st.tags.add(k));
  let day = '';
  $('list').innerHTML = rows.map(n => {
    const ld = localDay(n);
    const d = ld !== day ? `<div class="day">${new Date(ld + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}</div>` : '';
    day = ld;
    const co = (n.companies || []).map(c => c.listed ? `<span class="tk" title="${h(c.name)} · ${h(c.exchange)}">${h(c.ticker)}</span>` : `<span>${h(c.name)}</span>`).join('');
    const isNew = n.added && n.added > lastVisit ? '<span class="new">Nuova</span>' : '';
    return `${d}<article><a href="${h(n.url)}" target="_blank" rel="noopener">${h(n.title)}</a><p>${h(n.summary)}</p>
      <div class="meta">${isNew}${co}<span class="ev">${EV[n.event] || ''}</span><span>· ${n.published ? hhmm(n.published) + ' · ' : ''}${h(srcName[n.source] || n.source)}</span></div></article>`;
  }).join('') || '<div class="empty">Nessuna notizia con questi filtri.</div>';
}

function renderSources() {
  const cnt = {}, last = {};
  news.forEach(n => { cnt[n.source] = (cnt[n.source] || 0) + 1; if (n.published && !(last[n.source] > n.published)) last[n.source] = n.published; });
  $('srclist').innerHTML = sources.sources.map(s => `<article class="src">
    <div><b>${h(s.name)}</b> <span class="${s.status === 'ok' ? 'ok' : 'err'}">${s.status === 'ok' ? '● attiva' : '● feed non trovato'}</span></div>
    <p><a href="${h(s.site)}" target="_blank" rel="noopener">${h(s.site.replace(/^https?:\/\//, ''))}</a> · ${cnt[s.id] || 0} notizie in archivio</p>
    <div class="meta"><span>${last[s.id] ? 'Ultima notizia ' + time(last[s.id]) : ''}</span>
    <a class="rm" href="https://github.com/${REPO}/delete/main/data/sources/${encodeURIComponent(s.id)}.json" target="_blank" rel="noopener">Rimuovi</a></div></article>`).join('');
}

function render() {
  document.body.dataset.view = st.view;
  chips($('tabs'), [['news', 'Notizie'], ['sources', 'Fonti']], k => st.view === k, k => st.view = k);
  $('updated').innerHTML = beat ? `<span class="${beat.ok ? 'ok' : 'err'}">●</span> Ultimo controllo ${time(beat.at)}` : '';
  st.view === 'news' ? renderNews() : renderSources();
}

async function load() {
  const t = Date.now();
  const [n, s] = await Promise.all([
    fetch(`data/news.json?t=${t}`).then(r => r.json()),
    fetch(`data/sources.json?t=${t}`).then(r => r.json()).catch(() => sources),
  ]);
  n.sort((x, y) => key(y).localeCompare(key(x)));
  if (Date.now() - beatAt > BEAT_MS) await heartbeat();
  if (known) alertNew(n.filter(x => !known.has(x.url) && isListed(x)));
  known = new Set(n.map(x => x.url));
  news = n; sources = s;
  srcName = Object.fromEntries(s.sources.map(x => [x.id, x.name]));
  render();
}

// Ultimo controllo eseguito, letto da GitHub Actions (indipendente dall'arrivo di notizie)
async function heartbeat() {
  beatAt = Date.now();
  try {
    const r = await (await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/poll.yml/runs?per_page=1&status=completed`)).json();
    const w = r.workflow_runs?.[0];
    if (w) beat = { at: w.updated_at, ok: w.conclusion === 'success' };
  } catch { }
}

// Avviso sul PC mentre la pagina è aperta (non servono le chiavi)
function alertNew(items) {
  if (!items.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  items.slice(0, 5).forEach(a => {
    const nt = new Notification(a.companies.filter(c => c.listed).map(c => c.ticker).join(', ') + ' · ' + (EV[a.event] || ''), { body: a.title, icon: 'icon.svg' });
    nt.onclick = () => window.open(a.url, '_blank');
  });
}

$('addsrc').onsubmit = e => {
  e.preventDefault();
  const name = $('sname').value.trim();
  let site = $('ssite').value.trim();
  if (!/^https?:\/\//.test(site)) site = 'https://' + site;
  const id = name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'fonte';
  const value = JSON.stringify({ name, site }, null, 1);
  window.open(`https://github.com/${REPO}/new/main?filename=${encodeURIComponent(`data/sources/${id}.json`)}&value=${encodeURIComponent(value)}`, '_blank');
  $('srcmsg').hidden = false;
  e.target.reset();
};

$('ev').innerHTML += Object.entries(EV).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('ev').onchange = e => { st.ev = e.target.value; render(); };
$('q').oninput = e => { st.q = e.target.value; render(); };

const b64 = s => Uint8Array.from(atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
$('notify').onclick = async () => {
  if (!('Notification' in window)) return alert('Su iPhone: aggiungi prima l’app alla schermata Home (iOS 16.4+), poi riaprila da lì.');
  if (await Notification.requestPermission() !== 'granted') return;
  $('notify').textContent = '🔔 Attive';
  try { // facoltativo: notifiche anche ad app chiusa
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID_PUBLIC) });
    $('sub').value = JSON.stringify(sub);
    $('dlg').showModal();
  } catch { }
};
if ('Notification' in window && Notification.permission === 'granted') $('notify').textContent = '🔔 Attive';

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
addEventListener('pagehide', () => store('lastVisit', new Date().toISOString()));
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && load());
setInterval(() => document.visibilityState === 'visible' && load(), REFRESH_MS);
load();
