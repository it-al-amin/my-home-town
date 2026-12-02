// Village names of every union, from the official Union Parishad portals (*.netrokona.gov.bd).
//
//   node scraper/node/union_villages.mjs
//
// 1. The national portal's geo API lists Netrokona's unions and each union portal's domain
//    (/ajax/get/upazilla|union/{id}/list, /ajax/get/office-level/{union level}/offices?...).
// 2. On each union portal, the "এক নজরে …", "ওয়ার্ডভিত্তিক লোক সংখ্যা" and other village pages are read and the
//    village names (+ 2011 census population when the page has a table) are extracted.
// Writes src/data/geo/villages/<upazilaId>.json = { <BBS union name>: { url, villages: [{ bn, population? }] } },
// loaded by the union close-up map. Names only: these pages give no coordinates.
//
// Polite: one request at a time with a 1.5 s gap, own User-Agent, TLS verification on.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// gov.bd omits its Sectigo intermediate certificate; add it to the trust chain (see district_sources.mjs).
const EXTRA_CA = 'scraper/config/certs/sectigo-dv-r36.pem';
if (!process.env.NODE_EXTRA_CA_CERTS && fs.existsSync(EXTRA_CA)) {
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_EXTRA_CA_CERTS: path.resolve(EXTRA_CA) } });
  process.exit(r.status ?? 1);
}

const UA = 'NetrokonaPortalBot/1.0 (community information portal; respects robots.txt)';
const API_HOST = 'https://netrokona.gov.bd';
const UNION_LEVEL = '626a41e552093d4768e64b15'; // "union_level" office level of the national portal
const UNION_PORTAL_TYPE = '6915c8c02d68425160fc40ee'; // office type "ইউনিয়ন পোর্টাল"
const OUT_DIR = 'frontend/src/data/geo/villages';
const BOUNDARIES = JSON.parse(fs.readFileSync('frontend/src/data/geo/union-boundaries.json', 'utf8'));
const UPAZILA_IDS = {
  'NETROKONA SADAR': 'netrokona-sadar', DURGAPUR: 'durgapur', KALMAKANDA: 'kalmakanda', ATPARA: 'atpara', KHALIAJURI: 'khaliajuri',
  MOHANGANJ: 'mohanganj', BARHATTA: 'barhatta', KENDUA: 'kendua', MADAN: 'madan', PURBADHALA: 'purbadhala',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function get(url, json = false) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const wait = last + 1500 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest' }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return json ? await res.json() : await res.text();
    } catch (e) {
      if (attempt === 3) throw new Error(`${url}: ${e.message}`);
      await sleep(4000 * attempt);
    }
  }
}

/* ------------------------------ text helpers ------------------------------ */

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m));
/** Rich-text blocks of a gov.bd page → cells (table cells / lines / comma-separated items). */
function cellsOf(html) {
  const blocks = [...html.matchAll(/<rt-renderer[^>]*>([\s\S]*?)<\/rt-renderer>/g)].map((m) => decode(decode(m[1])));
  const text = blocks
    .join('\n')
    .replace(/<\/(p|tr|li|h\d|div|t[dh])>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .normalize('NFC');
  return text
    .split(/\n|[,،;।]|\s[-–]\s/)
    .map((s) => s.replace(/[\s ]+/g, ' ').trim())
    .filter(Boolean)
    // "বেকুরিকান্দা ৪৭১৯" (name and population in one cell) → two cells
    .flatMap((s) => {
      const m = s.match(/^([ঀ-৥ৰ-৿][ঀ-৥ৰ-৿\s'-]*?)\s+([০-৯0-9][০-৯0-9,]*)\s*(?:জন)?$/);
      return m ? [m[1], m[2]] : [s];
    });
}
// য় / ড় / ঢ় have two Unicode spellings. Page text is NFC; so must every Bangla regex be, or it silently never matches.
function nfc(re) {
  return new RegExp(re.source.normalize('NFC'), re.flags);
}
const VILLAGE_PAGE = nfc(/এক\s*নজরে|ওয়ার্ড\s*ভিত্তিক|ওয়ার্ডভিত্তিক|গ্রাম|লোক\s*সংখ্যা|জনসংখ্যা/);
const WARD_OR_VILLAGE = nfc(/ওয়ার্ড|গ্রাম/);
const BN ='০১২৩৪৫৬৭৮৯';
const toNum = (s) => Number(s.replace(/[০-৯]/g, (d) => BN.indexOf(d)).replace(/[,\s]/g, ''));
const isNumber = (s) => /^[০-৯0-9][০-৯0-9,]*\s*(জন)?$/.test(s);
const STOP_WORDS = nfc(/নাম|সংখ্যা|মোট|ক্রমিক|ক্রঃ|নং|ওয়ার্ড|ইউনিয়ন|উপজেলা|জেলা|পরিষদ|তথ্যসূত্র|আদমশুমারি|আদমশুমারী|জনসংখ্যা|পুরুষ|মহিলা|শিক্ষা|মৌজা|আয়তন|চেয়ারম্যান|সদস্য|বাজার|বিদ্যালয়|মাদ্রাসা|মসজিদ|অফিস|সড়ক|রাস্তা|কিঃ|কি\.মি|বর্গ|সাল|তারিখ|ভোটার|খানা|পরিবার/);
/** "১। বড় কাইলাটী" → "বড় কাইলাটী"; null when it does not look like a village name. */
function villageName(raw) {
  const s = raw
    .replace(/^[\s(]*[০-৯0-9]+\s*[.)।:]?\s*/, '') // serial number
    .replace(/^[ক-হ]\)\s*/, '')
    .replace(/[:.)(]+$/g, '')
    .trim();
  if (!/^[ঀ-৿][ঀ-৿\s'-]*$/.test(s) || /[০-৯]/.test(s)) return null; // Bangla letters only, no digits
  if (s.length < 2 || s.length > 28 || s.split(' ').length > 4) return null;
  if (STOP_WORDS.test(s)) return null;
  return s;
}
const LIST_START = nfc(/গ্রাম(?:সমূহের|সমূহ|গুলোর|গুলো|ের)?\s*(?:নাম|তালিকা)|গ্রামসমূহ/);
const LIST_END = nfc(/^[ক-হ]\)|জনবল|মৌজা|হাট|বাজার|শিক্ষা|চেয়ারম্যান|ইউনিয়ন\s*পরিষদ|আয়তন|লোকসংখ্যা|জনসংখ্যা[^\s]*\s*[:–-]/);

/** Village names (+ population) from one page's cells. */
function extractVillages(cells, lenient = false) {
  const out = [];
  // a) Table: name followed by its population ("গ্রামের নাম | জনসংখ্যা").
  const hasPopTable = cells.some((c) => /গ্রামের\s*নাম/.test(c)) && cells.some((c) => /জনসংখ্যা|লোকসংখ্যা|লোক সংখ্যা/.test(c));
  if (hasPopTable) {
    for (let i = 0; i < cells.length - 1; i++) {
      const name = villageName(cells[i]);
      if (name && isNumber(cells[i + 1])) out.push({ bn: name, population: toNum(cells[i + 1]) || undefined });
    }
  }
  // b) List after a "গ্রামসমূহের নাম" heading.
  if (!out.length) {
    const start = cells.findIndex((c) => LIST_START.test(c));
    if (start !== -1) {
      for (let i = start + 1; i < Math.min(cells.length, start + 220); i++) {
        if (LIST_END.test(cells[i]) && out.length) break;
        const name = villageName(cells[i].replace(/^.*গ্রাম\s*[:–-]\s*/, ''));
        if (name) out.push({ bn: name });
      }
    }
  }
  // c) A page whose TITLE says it lists villages/wards, but whose table has no recognisable header:
  //    every cell that looks like a village name (+ the number after it, if any).
  if (!out.length && lenient) {
    for (let i = 0; i < cells.length; i++) {
      const name = villageName(cells[i]);
      if (name) out.push({ bn: name, population: isNumber(cells[i + 1] ?? '') ? toNum(cells[i + 1]) || undefined : undefined });
    }
    if (out.length < 5) out.length = 0; // a handful of stray words is not a village list
  }
  return out;
}

/* ---------------------------- union matching ---------------------------- */

const skeleton = (s) => s.toLowerCase().replace(/union|paurashava/g, '').replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1').replace(/[aeiouyw]/g, '').replace(/h/g, '');
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
/** Best boundary-file union for an API union title (within the same upazila), or null. */
function matchUnion(upazilaId, titleEn, taken) {
  const k = skeleton(titleEn);
  let best = null;
  for (const u of BOUNDARIES[upazilaId] ?? []) {
    if (/Paurashava/.test(u.name) || taken.has(u.name)) continue;
    const s = skeleton(u.name);
    const score = s === k ? 0 : s.startsWith(k) || k.startsWith(s) ? 0.5 : lev(s, k);
    if (!best || score < best.score) best = { name: u.name, score };
  }
  return best && best.score <= Math.max(1, Math.floor(k.length / 4)) ? best.name : null;
}

/* --------------------------------- main --------------------------------- */

const divisions = await get(`${API_HOST}/ajax/get/division/list`, true);
const mym = divisions.find((d) => /Mymensingh/i.test(d.title_en));
const districts = await get(`${API_HOST}/ajax/get/district/${mym._id}/list`, true);
const nk = districts.find((d) => /Netr[oa]k[oa]na/i.test(d.title_en) || /নেত্রকোণা|নেত্রকোনা/.test(d.title_bn));
const upazilas = await get(`${API_HOST}/ajax/get/upazilla/${nk._id}/list`, true);

const TAKEN = {};
const takenBy = (upazilaId) => (TAKEN[upazilaId] ||= new Set());
const result = {};
const report = { unions: 0, matched: 0, withVillages: 0, villages: 0, problems: [] };
for (const up of upazilas) {
  const upazilaId = UPAZILA_IDS[up.title_en.trim().toUpperCase()];
  if (!upazilaId) { report.problems.push(`unknown upazila ${up.title_en}`); continue; }
  const unions = await get(`${API_HOST}/ajax/get/union/${up._id}/list`, true);
  for (const un of unions) {
    report.unions++;
    const label = `${upazilaId}/${un.title_en} (${un.title_bn})`;
    // The API files some unions under the wrong upazila (e.g. Purbadhala's under Netrokona Sadar), so fall back
    // to every upazila when the listed one has no matching boundary.
    let target = upazilaId;
    let sourceName = matchUnion(upazilaId, un.title_en, takenBy(upazilaId));
    for (const other of Object.keys(BOUNDARIES)) {
      if (sourceName) break;
      sourceName = matchUnion(other, un.title_en, takenBy(other));
      if (sourceName) target = other;
    }
    if (!sourceName) { report.problems.push(`no boundary match: ${label}`); continue; }
    takenBy(target).add(sourceName);
    report.matched++;
    try {
      const offices = await get(`${API_HOST}/ajax/get/office-level/${UNION_LEVEL}/offices?office_type_id=${UNION_PORTAL_TYPE}&loc_id=${un._id}&loc_type=loc_union_id`, true);
      const domain = offices?.[0]?.domain;
      if (!domain) { report.problems.push(`no portal: ${label}`); continue; }
      const base = `https://${domain}`;
      const home = await get(base + '/');
      const pages = [...new Map([...home.matchAll(/<a[^>]+href="(\/pages\/static-pages\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], decode(m[2].replace(/<[^>]+>/g, '')).trim().normalize('NFC')])).entries()]
        .filter(([, t]) => VILLAGE_PAGE.test(t) && !/পুলিশ|আদালত/.test(t))
        // Population tables first (they carry numbers), then lists.
        .sort(([, a], [, b]) => Number(/সংখ্যা|ভিত্তিক/.test(b)) - Number(/সংখ্যা|ভিত্তিক/.test(a)))
        .slice(0, 4);
      let villages = [];
      let url = base;
      for (const [href, title] of pages) {
        const found = extractVillages(cellsOf(await get(base + href)), WARD_OR_VILLAGE.test(title));
        // Prefer the richer page; merge populations from a table into a plain list.
        if (found.length > villages.length) { villages = found; url = base + href; }
        if (villages.length >= 5 && villages.some((v) => v.population)) break;
      }
      const seen = new Set();
      villages = villages.filter((v) => !seen.has(v.bn.replace(/\s+/g, '')) && seen.add(v.bn.replace(/\s+/g, '')));
      if (villages.length >= 3) {
        (result[target] ||= {})[sourceName] = { url, villages };
        report.withVillages++;
        report.villages += villages.length;
        console.log(`  ${label} -> ${sourceName}: ${villages.length} villages`);
      } else {
        report.problems.push(`no village list found: ${label} (${base})`);
      }
    } catch (e) {
      report.problems.push(`failed: ${label}: ${e.message}`);
    }
  }
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [upazilaId, data] of Object.entries(result)) {
  const file = path.join(OUT_DIR, `${upazilaId}.json`);
  // Keep unions from the previous run that this run could not read (a portal being down must not delete data).
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  fs.writeFileSync(file, JSON.stringify({ ...prev, ...data }) + '\n');
}
console.log(`\nunions ${report.unions}, matched ${report.matched}, with villages ${report.withVillages}, villages ${report.villages}`);
if (report.problems.length) console.log('problems:\n  ' + report.problems.join('\n  '));
