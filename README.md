# Defense Radar

PWA statica + poller su GitHub Actions. Zero server, zero costi.

```
GitHub Actions (ogni 15')  →  RSS dei 3 siti  →  classifica  →  data/news.json (commit)
                                                       └→ Web Push se c'è una società quotata
GitHub Pages  →  PWA (index.html, app.js, sw.js)  legge data/news.json
```

## Setup (10 minuti)
1. Crea un repo GitHub e carica questa cartella. Settings → Pages → Deploy from branch `main` / root.
2. Genera le chiavi VAPID: `npx web-push generate-vapid-keys`
3. Settings → Secrets → Actions: `VAPID_PUBLIC`, `VAPID_PRIVATE` (opzionale: `ANTHROPIC_API_KEY`).
4. In `app.js` sostituisci `INSERISCI_LA_TUA_VAPID_PUBLIC_KEY` con la chiave pubblica.
5. Apri l'URL di Pages sul telefono → **Aggiungi a Home** (obbligatorio su iPhone, iOS 16.4+) → apri dall'icona → 🔔 Notifiche.
6. Copia il JSON mostrato nel secret `PUSH_SUBS` come array: `[ {...} ]`.
7. Actions → poll → *Run workflow* per il primo giro.

## Classificazione
- Default: dizionario di ~120 società quotate (`scripts/companies.json`, nome → ticker, borsa, alias) + regole per evento e tag tecnologici.
- Con `ANTHROPIC_API_KEY`: ogni nuova notizia passa da Claude Haiku, che riconosce anche società fuori dal dizionario e startup (costo ~€0,01/giorno).

## Limiti noti
- Il cron di GitHub può ritardare di 5–20 minuti.
- Le iscrizioni push stanno in un secret: va bene per uso personale, non per più utenti.

## Verso il prodotto
| Step | Cosa cambia |
|---|---|
| Multi-utente | Poller su Cloudflare Worker (cron) + D1 per news e iscrizioni; endpoint `/subscribe` |
| Startup | Già marcate (`startup`, evento `funding`): attivare la notifica anche per round > soglia |
| Filtri tecnologici | Tag già presenti; aggiungere sotto-tag (es. guida droni, laser) e preferenze notifiche per utente |
| Più fonti | Basta aggiungere il feed in `FEEDS` |
