// Ersatzabruf der Shopify-Rohdaten (28.11.2026): Seit 20.11.2026 weist Shopify jeden Abruf von sigma (Schweizer Heim-IP,
// dort läuft der Datenlauf seit 14.11.2026) mit HTTP 429 ab, die Preise der Seite blieben über eine Woche alt. Dieser Leser
// läuft im öffentlichen Repo laurinvalerian/heatandtimber-preise (Workflow roh.yml, dort als roh.mjs; GitHub-Runner,
// unbegrenzte Minuten), liest /products.json genau wie scripts/sammler-shopify.mjs (gleiche Adresse, Kennung, Markt-Cookie,
// Pausen) und legt die Rohdaten als roh.tgz ins Release "roh". Den Abruf startet und holt scripts/roh-ersatz.mjs im Datenlauf.
// Quelle ist diese Datei im Hauptrepo; nach einer Änderung die Kopie im öffentlichen Repo nachführen.
// Lauf: SHOPS='[{"id":"...","base":"https://...","land":"uk"}]' LAUF=<kennung> node roh.mjs, ohne SHOPS aus auftrag.json ({ lauf, shops },
// vom Datenlauf auf den Branch auftrag gelegt)   Ergebnis: roh/<id>.json, roh/stand.json (mit _lauf)
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';

const KENNUNG = 'Mozilla/5.0 (heatandtimber-daten)';
const SEITE = 250;
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

/** Nur saubere Einträge: id aus Kleinbuchstaben, Ziffern und Bindestrich, base eine reine https-Adresse ohne Pfad */
export const gueltig = (s) => /^[a-z0-9-]{1,60}$/.test(s?.id ?? '') && /^https:\/\/[a-z0-9.-]+$/.test(s?.base ?? '') && (s.land === undefined || ['us', 'uk'].includes(s.land));

export async function shopLesen(s, { abruf = fetch, pause = warte } = {}) {
  const kopf = { 'User-Agent': KENNUNG, ...(s.land ? { Cookie: `localization=${s.land === 'uk' ? 'GB' : 'US'}` } : {}) };
  const alle = [];
  for (let seite = 1; seite <= 40; seite++) {
    const r = await abruf(`${s.base}/products.json?limit=${SEITE}&page=${seite}`, { headers: kopf, signal: AbortSignal.timeout(30_000) });
    const typ = (r.headers.get('content-type') ?? '').split(';')[0].trim();
    if (!r.ok || !/json/.test(typ)) throw new Error(`HTTP ${r.status} ${typ || 'ohne Typ'} auf Seite ${seite}`);
    const { products } = await r.json();
    if (!Array.isArray(products)) throw new Error(`Antwort ohne Produktliste auf Seite ${seite}`);
    if (seite === 1 && !products.length) throw new Error('leere Produktliste auf Seite 1');
    alle.push(...products);
    if (products.length < SEITE) break;
    await pause(700);
  }
  return alle;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const auftrag = !process.env.SHOPS && existsSync('auftrag.json') ? JSON.parse(readFileSync('auftrag.json', 'utf8')) : null;
  const shops = auftrag ? auftrag.shops : JSON.parse(process.env.SHOPS || '[]');
  mkdirSync('roh', { recursive: true });
  const stand = { _lauf: String(auftrag?.lauf ?? process.env.LAUF ?? '').slice(0, 80) };
  for (const s of shops) {
    if (!gueltig(s)) { console.error(`ungültiger Eintrag: ${JSON.stringify(s).slice(0, 120)}`); continue; }
    try {
      const alle = await shopLesen(s);
      writeFileSync(`roh/${s.id}.json`, JSON.stringify(alle));
      stand[s.id] = { um: new Date().toISOString(), anzahl: alle.length };
      console.log(`${s.id}: ${alle.length} Produkte`);
    } catch (e) {
      stand[s.id] = { fehler: String(e.message).slice(0, 200) };
      console.error(`${s.id}: ${e.message}`);
    }
    await warte(1000);
  }
  writeFileSync('roh/stand.json', JSON.stringify(stand, null, 1));
}
