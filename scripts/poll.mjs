// Poller: legge i feed RSS, classifica, aggiorna data/news.json, invia push per società quotate.
// Uso: node scripts/poll.mjs   (env: VAPID_PUBLIC, VAPID_PRIVATE, PUSH_SUBS, ANTHROPIC_API_KEY opzionale)
import fs from 'node:fs';

// Fonti: un file per fonte in data/sources/<id>.json  { name, site, feed? }
const SRC_DIR = new URL('../data/sources/', import.meta.url);
const SRC_INDEX = new URL('../data/sources.json', import.meta.url);
const NEWS = new URL('../data/news.json', import.meta.url);
const COMPANIES = JSON.parse(fs.readFileSync(new URL('./companies.json', import.meta.url)));
const MAX_ITEMS = 2000;

const TAGS = {
  drones: /\b(drone|uav|uas|unmanned aerial|loitering|quadcopter|fpv)\b/i,
  'counter-drone': /\b(counter[- ]drone|c-uas|counter-uas|interceptor drone|anti-drone)\b/i,
  ai: /\b(ai|artificial intelligence|machine learning|autonom|agentic)\b/i,
  'laser-directed-energy': /\b(laser|directed[- ]energy|high-power microwave|hpm)\b/i,
  missiles: /\b(missile|interceptor|hypersonic|rocket)\b/i,
  space: /\b(satellite|space|orbit|launch vehicle)\b/i,
  naval: /\b(navy|naval|ship|frigate|corvette|submarine|usv|uuv|vessel)\b/i,
  'land-vehicles': /\b(tank|armored|armoured|vehicle|howitzer|ugv)\b/i,
  aircraft: /\b(aircraft|fighter|jet|helicopter|bomber|f-35|f-16)\b/i,
  cyber: /\b(cyber|hack|malware)\b/i,
  'electronic-warfare': /\b(electronic warfare|jamm|spoof|gps-denied|ew)\b/i,
  munitions: /\b(munition|ammunition|shell|artillery|propellant|warhead)\b/i,
  'sensors-radar': /\b(radar|sensor|lidar|infrared|optronic)\b/i,
  robotics: /\b(robot|robotic)\b/i,
  manufacturing: /\b(factory|production|manufactur|plant|facility)\b/i,
};
const EVENTS = [
  ['contract', /\b(contract|award|deal|order|selects?|taps|wins|procure)\b/i],
  ['funding', /\b(raises?|funding|series [a-e]|seed round|investment|valuation)\b/i],
  ['m&a', /\b(acquir|acquisition|merger|buyout|takeover|stake)\b/i],
  ['partnership', /\b(partner|team(s|ing)? (up|with)|joint venture|mou|agreement)\b/i],
  ['test', /\b(test|trial|demonstrat|flight)\b/i],
  ['delivery', /\b(deliver|handover|receives?)\b/i],
  ['innovation', /\b(unveil|launch|develop|introduc|new|first)\b/i],
];

const decode = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#8217;|&rsquo;/g, '’').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (xml, t) => decode((xml.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [, ''])[1]);

// Orario esatto di pubblicazione (ISO, UTC) + giorno. Se il feed non ha una data valida usa "adesso".
const when = s => { const d = new Date(s); const iso = (isNaN(d) ? new Date() : d).toISOString(); return { published: iso, date: iso.slice(0, 10) }; };
function parse(xml, source) {
  const rss = [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/g)].map(([, it]) => ({
    source, title: tag(it, 'title'), url: tag(it, 'link'),
    ...when(tag(it, 'pubDate') || tag(it, 'dc:date')),
    summary: tag(it, 'description').split(' ').slice(0, 30).join(' '),
  }));
  if (rss.length) return rss;
  return [...xml.matchAll(/<entry[\s>]([\s\S]*?)<\/entry>/g)].map(([, it]) => ({ // Atom
    source, title: tag(it, 'title'), url: (it.match(/<link[^>]*href="([^"]+)"/) || [, ''])[1],
    ...when(tag(it, 'published') || tag(it, 'updated')),
    summary: (tag(it, 'summary') || tag(it, 'content')).split(' ').slice(0, 30).join(' '),
  }));
}
// Ordinamento cronologico: orario esatto; le notizie senza orario vanno in fondo alla loro giornata.
const key = n => n.published || `${n.date}T00:00:00.000Z`;

const UA = { headers: { 'user-agent': 'Mozilla/5.0 DefenseRadar/0.2' } };
const isFeed = x => /<(rss|feed|rdf:RDF)[\s>]/.test(x);
// Prova il feed indicato, poi /feed/, /rss, /feed.xml e il <link rel="alternate"> della home.
async function findFeed(src) {
  const base = src.site.replace(/\/+$/, '');
  const tries = [src.feed, `${base}/feed/`, `${base}/rss`, `${base}/feed.xml`, `${base}/rss.xml`].filter(Boolean);
  for (const u of tries) {
    try { const x = await (await fetch(u, UA)).text(); if (isFeed(x)) return [u, x]; } catch {}
  }
  try {
    const html = await (await fetch(base, UA)).text();
    const m = html.match(/<link[^>]+type="application\/(rss|atom)\+xml"[^>]*href="([^"]+)"/i);
    if (m) { const u = new URL(m[2], base).href; const x = await (await fetch(u, UA)).text(); if (isFeed(x)) return [u, x]; }
  } catch {}
  return [null, null];
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RX = Object.entries(COMPANIES).map(([name, [ticker, exchange, ...al]]) =>
  [name, ticker, exchange, new RegExp(`\\b(${[name, ...al].map(esc).join('|')})\\b`, 'i')]);

function classifyLocal(a) {
  const text = `${a.title} ${a.summary}`;
  const companies = RX.filter(r => r[3].test(text)).map(([name, ticker, exchange]) => ({ name, listed: true, ticker, exchange }));
  return {
    companies,
    event: (EVENTS.find(([, r]) => r.test(text)) || ['other'])[0],
    tags: Object.keys(TAGS).filter(k => TAGS[k].test(text)),
    startup: /\bstartup|start-up\b/i.test(text),
  };
}

// Opzionale: LLM per riconoscere anche società non presenti nel dizionario.
async function classifyLLM(a) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-haiku-5-5', max_tokens: 300,
      messages: [{ role: 'user', content: `Defense news. Return ONLY JSON {"companies":[{"name","listed":bool,"ticker","exchange"}],"event":"contract|innovation|funding|m&a|partnership|test|delivery|other","tags":[subset of ${Object.keys(TAGS).join(',')}],"startup":bool}.\nTitle: ${a.title}\nText: ${a.summary}` }],
    }),
  });
  const j = await r.json();
  return JSON.parse(j.content[0].text.match(/\{[\s\S]*\}/)[0]);
}

async function push(newsListed) {
  const subs = JSON.parse(process.env.PUSH_SUBS || '[]');
  if (!subs.length || !newsListed.length) return;
  const webpush = (await import('web-push')).default;
  webpush.setVapidDetails('mailto:radar@example.com', process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
  for (const a of newsListed) {
    const tickers = a.companies.filter(c => c.listed).map(c => c.ticker).join(', ');
    const payload = JSON.stringify({ title: `${tickers} · ${a.event}`, body: a.title, url: a.url });
    await Promise.allSettled(subs.map(s => webpush.sendNotification(s, payload)));
  }
}

const news = JSON.parse(fs.readFileSync(NEWS));
const seen = new Set(news.map(n => n.url));
const known = new Set(news.map(n => n.source));
const now = new Date().toISOString();
const fresh = [], silent = new Set(), index = [];

for (const file of fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.json')).sort()) {
  const id = file.slice(0, -5);
  const src = JSON.parse(fs.readFileSync(new URL(file, SRC_DIR)));
  const [feed, xml] = await findFeed(src);
  let n = 0;
  if (xml) {
    if (!known.has(id)) silent.add(id); // fonte nuova: importa lo storico senza notifiche
    for (const a of parse(xml, id)) if (a.url && !seen.has(a.url)) { seen.add(a.url); a.added = now; fresh.push(a); n++; }
  }
  index.push({ id, name: src.name, site: src.site, feed, status: xml ? 'ok' : 'error' });
  console.log(`${id}: ${xml ? 'ok' : 'ERRORE feed'} · nuove ${n}`);
}

for (const a of fresh) {
  let c = classifyLocal(a);
  if (process.env.ANTHROPIC_API_KEY) try { c = await classifyLLM(a); } catch (e) { console.error('llm', e.message); }
  Object.assign(a, c);
}
// Scrive solo se qualcosa è cambiato: niente commit né ripubblicazione del sito a vuoto.
if (fresh.length) {
  const all = [...fresh, ...news].sort((x, y) => key(y).localeCompare(key(x))).slice(0, MAX_ITEMS);
  fs.writeFileSync(NEWS, JSON.stringify(all));
}
const idx = JSON.stringify({ sources: index }, null, 1);
let old = ''; try { old = fs.readFileSync(SRC_INDEX, 'utf8'); } catch {}
if (idx !== old) fs.writeFileSync(SRC_INDEX, idx);
await push(fresh.filter(a => !silent.has(a.source) && a.companies?.some(c => c.listed)));
console.log(`totale nuove: ${fresh.length}`);
