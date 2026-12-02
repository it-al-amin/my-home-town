import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ExternalLink, Waves, Feather, Music, Palette, BookOpen, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { toBnDigits } from '../../lib/bnCalendar';
import {
  loadWikiHeritage,
  type HeritagePerson,
  type HeritageRiver,
  type WikiHeritage,
  formatSourceDate,
  type HeritageArticle,
  type HeritageFactKey,
  type HeritageGroup,
  type WikiImage,
} from '../../data/aggregated/district';

// Rivers, writers/poets, folk musicians, artists and folk literature of Netrokona, from bn.wikipedia
// (scraped by `node scraper/node/district_sources.mjs heritage`). In English the English Wikipedia intro
// is shown when the article has one; otherwise the Bangla text is shown and labelled as such.

const EMPTY: WikiHeritage = { licence: '', sources: [], rivers: [], people: [], literature: [] };
const HeritageContext = createContext<WikiHeritage>(EMPTY);
const useHeritage = () => useContext(HeritageContext);

/** Loads the scraped heritage data (its own chunk) and renders every heritage section. */
export const WikiHeritageSections: React.FC = () => {
  const { language } = useLanguage();
  const [data, setData] = useState<WikiHeritage | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadWikiHeritage().then(
      (d) => live && setData(d),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);
  if (!data) {
    return (
      <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400" role="status">
        {failed
          ? language === 'bn' ? 'তথ্য লোড করা যায়নি। পাতাটি আবার খুলুন।' : 'Could not load this section. Please reload the page.'
          : language === 'bn' ? 'নদী, কবি ও সাহিত্যের তথ্য লোড হচ্ছে…' : 'Loading rivers, poets and literature…'}
      </p>
    );
  }
  return (
    <HeritageContext.Provider value={data}>
      <LiteraryPeopleSection />
      <FolkLiteratureSection />
      <RiversSection />
      <HeritageSourceNote />
    </HeritageContext.Provider>
  );
};

/** Article text in the current language (English Wikipedia when available). */
function useArticleText(a: HeritageArticle) {
  const { language } = useLanguage();
  const english = language === 'en' && a.en ? a.en : null;
  return {
    title: english ? english.title.replace(/\s*\([^)]*\)$/, '') : a.title.replace(/\s*\([^)]*\)$/, ''),
    extract: english ? english.extract : a.extract,
    url: english ? english.url : a.url,
    lang: english || language === 'bn' ? language : 'bn',
    bnOnly: language === 'en' && !english,
  };
}

const Credit: React.FC<{ image: WikiImage }> = ({ image }) => (
  <a href={image.pageUrl} target="_blank" rel="noopener noreferrer" className="block text-[10px] leading-tight text-slate-400 hover:text-emerald-700 truncate">
    © {image.author} · {image.licence}
  </a>
);

const WikiLink: React.FC<{ url: string }> = ({ url }) => {
  const { language } = useLanguage();
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
      {language === 'bn' ? 'উইকিপিডিয়ায় পড়ুন' : 'Read on Wikipedia'}
      <ExternalLink className="w-3 h-3" aria-hidden="true" />
    </a>
  );
};

const BnOnlyNote: React.FC = () => <span className="text-[11px] font-semibold text-slate-400">Bangla Wikipedia · no English article yet</span>;

/* ------------------- Full article + key facts (detail dialog) ------------------- */

const FACT_LABELS: Record<HeritageFactKey, { bn: string; en: string }> = {
  otherNames: { bn: 'অন্য নাম', en: 'Other names' },
  length: { bn: 'দৈর্ঘ্য', en: 'Length' },
  width: { bn: 'গড় প্রস্থ', en: 'Average width' },
  nature: { bn: 'প্রকৃতি', en: 'Nature (course)' },
  bwdb: { bn: 'পাউবো পরিচিতি নম্বর', en: 'BWDB river ID' },
  source: { bn: 'উৎস', en: 'Source' },
  mouth: { bn: 'পতিত / মোহনা', en: 'Mouth' },
  countries: { bn: 'দেশ', en: 'Countries' },
  districts: { bn: 'প্রবাহিত জেলা', en: 'Districts' },
  tributaries: { bn: 'উপনদী', en: 'Tributaries' },
  born: { bn: 'জন্ম', en: 'Born' },
  birthPlace: { bn: 'জন্মস্থান', en: 'Birthplace' },
  died: { bn: 'মৃত্যু', en: 'Died' },
  deathPlace: { bn: 'মৃত্যুস্থান', en: 'Place of death' },
  occupation: { bn: 'পেশা', en: 'Occupation' },
  genre: { bn: 'সাহিত্য/সংগীত ধারা', en: 'Genre' },
  education: { bn: 'শিক্ষা', en: 'Education' },
  notableWorks: { bn: 'উল্লেখযোগ্য কর্ম', en: 'Notable works' },
  awards: { bn: 'পুরস্কার ও সম্মাননা', en: 'Awards' },
  spouse: { bn: 'দাম্পত্যসঙ্গী', en: 'Spouse' },
};

/** "এক নজরে" key-facts table: the points worth memorising (BCS / general knowledge). */
const FactsTable: React.FC<{ facts: NonNullable<HeritageArticle['facts']> }> = ({ facts }) => {
  const { language } = useLanguage();
  const bn = language === 'bn';
  return (
    <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 overflow-hidden">
      <h4 className="px-4 py-2 text-sm font-extrabold text-amber-900 dark:text-amber-200 border-b border-amber-200 dark:border-amber-900/60">
        {bn ? 'এক নজরে গুরুত্বপূর্ণ তথ্য (বিসিএস ও সাধারণ জ্ঞান)' : 'Key facts at a glance (exam & general knowledge)'}
      </h4>
      <dl className="divide-y divide-amber-100 dark:divide-amber-900/40">
        {facts.map((f) => (
          <div key={f.key} className="grid grid-cols-[8.5rem_1fr] sm:grid-cols-[11rem_1fr] gap-3 px-4 py-2 text-sm">
            <dt className="font-semibold text-slate-600 dark:text-slate-300">{bn ? FACT_LABELS[f.key].bn : FACT_LABELS[f.key].en}</dt>
            <dd lang="bn" className="text-slate-900 dark:text-white">{f.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
};

const ArticleDialog: React.FC<{ article: HeritageArticle; onClose: () => void }> = ({ article, onClose }) => {
  const { language } = useLanguage();
  const bn = language === 'bn';
  const ref = useRef<HTMLDialogElement>(null);
  const t = useArticleText(article);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const englishIntro = !bn && article.en ? article.en.intro ?? article.en.extract : null;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="heritage-dialog-title"
      className="m-auto w-[min(56rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-2rem)] rounded-3xl p-0 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-2xl backdrop:bg-slate-950/70"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
        <h3 id="heritage-dialog-title" className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">{t.title}</h3>
        <button type="button" onClick={() => ref.current?.close()} className="p-2 -m-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={bn ? 'বন্ধ করুন' : 'Close'}>
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="p-5 sm:p-6 space-y-5">
        {article.image && (
          <figure className="sm:float-right sm:ms-5 sm:mb-3 sm:w-64">
            <img src={article.image.url} alt={t.title} className="w-full max-h-72 object-cover rounded-2xl bg-slate-100 dark:bg-slate-800" />
            <figcaption className="pt-1"><Credit image={article.image} /></figcaption>
          </figure>
        )}
        {article.facts && article.facts.length > 0 && <FactsTable facts={article.facts} />}

        {englishIntro && (
          <section className="space-y-2">
            <h4 className="text-base font-extrabold text-slate-900 dark:text-white">Overview (English Wikipedia)</h4>
            <p lang="en" className="text-sm leading-relaxed whitespace-pre-line">{englishIntro}</p>
          </section>
        )}

        <div lang="bn" className="space-y-4">
          {!bn && <h4 className="text-base font-extrabold text-slate-900 dark:text-white">Full article (Bangla Wikipedia)</h4>}
          {(article.sections ?? [{ heading: '', text: article.extract }]).map((s, i) => (
            <section key={i} className="space-y-1.5">
              {s.heading && <h4 className="text-base font-extrabold text-emerald-800 dark:text-emerald-300">{s.heading}</h4>}
              {s.text.split('\n').map((para, j) => (
                <p key={j} className="text-[15px] leading-relaxed text-slate-700 dark:text-slate-200">{para}</p>
              ))}
            </section>
          ))}
          {article.truncated && <p className="text-xs text-slate-500">{bn ? 'নিবন্ধটি দীর্ঘ; বাকি অংশ উইকিপিডিয়ায় পড়ুন।' : 'The article continues on Wikipedia.'}</p>}
        </div>

        <div className="clear-both flex flex-wrap gap-x-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <WikiLink url={article.url} />
          {article.en && !bn && <WikiLink url={article.en.url} />}
          <span className="py-1 text-[11px] text-slate-400">CC BY-SA 4.0</span>
        </div>
      </div>
    </dialog>
  );
};

/** "বিস্তারিত পড়ুন" button that opens the full article with its key facts. */
const DetailButton: React.FC<{ article: HeritageArticle }> = ({ article }) => {
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
      >
        <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
        {language === 'bn' ? 'বিস্তারিত ও তথ্য' : 'Details & facts'}
      </button>
      {open && <ArticleDialog article={article} onClose={() => setOpen(false)} />}
    </>
  );
};

/* ------------------------------- Rivers ------------------------------- */

const RiverCard: React.FC<{ river: HeritageRiver }> = ({ river }) => {
  const { language } = useLanguage();
  const bn = language === 'bn';
  const t = useArticleText(river);
  return (
    <article className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden flex flex-col shadow-xs hover:shadow-md transition">
      {river.image && (
        <figure>
          <img src={river.image.url} alt={t.title} loading="lazy" className="w-full h-44 object-cover bg-slate-100 dark:bg-slate-800" />
          <figcaption className="px-4 pt-1"><Credit image={river.image} /></figcaption>
        </figure>
      )}
      <div className="p-4 flex flex-col gap-2 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">{t.title}</h3>
          {river.lengthKm != null && (
            <span className="shrink-0 px-2 py-0.5 rounded-md text-[11px] font-bold bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 tabular-nums">
              {bn ? `${toBnDigits(river.lengthKm)} কিমি` : `${river.lengthKm} km`}
            </span>
          )}
        </div>
        {t.bnOnly && <BnOnlyNote />}
        <p lang={t.lang} className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-4">{t.extract}</p>
        <div className="mt-auto pt-1 flex flex-wrap items-center gap-x-3 gap-y-1"><DetailButton article={river} /><WikiLink url={t.url} /></div>
      </div>
    </article>
  );
};

/** All rivers side by side: the numbers that exam questions ask about. */
const RiverFactsTable: React.FC = () => {
  const WIKI_HERITAGE = useHeritage();
  const { language } = useLanguage();
  const bn = language === 'bn';
  const fact = (r: HeritageArticle, k: HeritageFactKey) => r.facts?.find((f) => f.key === k)?.value ?? '—';
  const rows = [...WIKI_HERITAGE.rivers].sort((a, b) => (b.lengthKm ?? 0) - (a.lengthKm ?? 0));
  const cols: HeritageFactKey[] = ['length', 'width', 'nature', 'bwdb', 'source', 'mouth'];
  return (
    <details className="group rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
      <summary className="cursor-pointer select-none px-4 sm:px-5 py-3 text-sm font-extrabold text-slate-800 dark:text-slate-100">
        {bn ? 'সব নদীর তুলনামূলক তথ্য-সারণি (দৈর্ঘ্য, প্রস্থ, পাউবো নম্বর…)' : 'All rivers compared (length, width, BWDB ID…)'}
      </summary>
      <div className="overflow-x-auto border-t border-slate-100 dark:border-slate-800">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
              <th className="py-2 px-4 font-semibold">{bn ? 'নদী' : 'River'}</th>
              {cols.map((c) => <th key={c} className="py-2 px-2 font-semibold">{bn ? FACT_LABELS[c].bn : FACT_LABELS[c].en}</th>)}
            </tr>
          </thead>
          <tbody lang="bn">
            {rows.map((r) => (
              <tr key={r.title} className="border-b border-slate-100 dark:border-slate-800 last:border-0 align-top">
                <th scope="row" className="py-2 px-4 text-left font-bold text-slate-900 dark:text-white whitespace-nowrap">
                  <a href={r.url} target="_blank" rel="noopener noreferrer" className="hover:text-emerald-700 hover:underline">{r.title}</a>
                </th>
                {cols.map((c) => <td key={c} className="py-2 px-2 text-slate-700 dark:text-slate-200">{fact(r, c)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
};

export const RiversSection: React.FC = () => {
  const WIKI_HERITAGE = useHeritage();
  const { language } = useLanguage();
  const bn = language === 'bn';
  const pictured = WIKI_HERITAGE.rivers.filter((r) => r.image);
  const others = WIKI_HERITAGE.rivers.filter((r) => !r.image);
  if (!WIKI_HERITAGE.rivers.length) return null;

  return (
    <section aria-labelledby="rivers-heading" className="space-y-6">
      <figure className="relative rounded-3xl overflow-hidden shadow-xl bg-slate-200 dark:bg-slate-800">
        <img
          src="/images/places/someshwari-river-1920.jpg"
          srcSet="/images/places/someshwari-river-960.jpg 960w, /images/places/someshwari-river-1920.jpg 1920w"
          sizes="(min-width: 1280px) 1216px, 100vw"
          alt={bn ? 'শুষ্ক মৌসুমে সোমেশ্বরী নদীর বালুচর, দূরে গারো পাহাড়' : 'Sandbars of the Someshwari in the dry season, with the Garo Hills behind'}
          className="w-full h-64 sm:h-96 object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-transparent" aria-hidden="true" />
        <figcaption className="absolute bottom-0 inset-x-0 p-5 sm:p-8 text-white space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-sky-500/25 border border-sky-300/40">
            <Waves className="w-3.5 h-3.5" aria-hidden="true" />
            {bn ? `${toBnDigits(WIKI_HERITAGE.rivers.length)}টি নদী` : `${WIKI_HERITAGE.rivers.length} rivers`}
          </span>
          <h2 id="rivers-heading" className="text-2xl sm:text-4xl font-black tracking-tight">{bn ? 'নেত্রকোণার নদ-নদী' : 'Rivers of Netrokona'}</h2>
          <p className="text-sm sm:text-base text-slate-100 max-w-2xl">
            {bn
              ? 'সোমেশ্বরী নদী, দুর্গাপুর। গারো পাহাড় থেকে নেমে আসা সোমেশ্বরী, কংস, ধনু ও মগড়া এই জেলার হাওর, কৃষি আর জীবনকে বাঁচিয়ে রেখেছে।'
              : 'The Someshwari at Durgapur. Flowing down from the Garo Hills, the Someshwari, Kangsha, Dhanu and Mogra feed the district’s haors, farms and daily life.'}
          </p>
        </figcaption>
      </figure>

      <RiverFactsTable />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {pictured.map((r) => <RiverCard key={r.title} river={r} />)}
      </div>

      {others.length > 0 && (
        <>
          <h3 className="text-lg font-extrabold text-slate-800 dark:text-slate-100">{bn ? 'আরও নদী' : 'More rivers'}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {others.map((r) => <RiverCard key={r.title} river={r} />)}
          </div>
        </>
      )}
    </section>
  );
};

/* ---------------------- Writers, musicians, artists ---------------------- */

const GROUPS: { id: HeritageGroup | 'all'; bn: string; en: string; icon: typeof Feather }[] = [
  { id: 'all', bn: 'সবাই', en: 'All', icon: BookOpen },
  { id: 'literature', bn: 'কবি ও সাহিত্যিক', en: 'Poets & writers', icon: Feather },
  { id: 'music', bn: 'বাউল ও সংগীত', en: 'Baul & music', icon: Music },
  { id: 'art', bn: 'শিল্পকলা', en: 'Visual arts', icon: Palette },
];

const PersonCard: React.FC<{ person: HeritagePerson }> = ({ person }) => {
  const { language } = useLanguage();
  const bn = language === 'bn';
  const t = useArticleText(person);
  const group = GROUPS.find((g) => g.id === person.group)!;
  return (
    <article className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-col gap-3 shadow-xs hover:shadow-md hover:border-emerald-300 dark:hover:border-emerald-700 transition">
      <div className="flex items-start gap-3">
        {person.image ? (
          <img src={person.image.url} alt={t.title} loading="lazy" className="w-16 h-16 shrink-0 rounded-xl object-cover object-top ring-1 ring-black/5 bg-slate-100" />
        ) : (
          <span className="w-16 h-16 shrink-0 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white text-2xl font-black flex items-center justify-center" aria-hidden="true">
            {t.title.charAt(0)}
          </span>
        )}
        <div className="min-w-0">
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-tight">{t.title}</h3>
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">{bn ? person.role : group.en}</p>
          {bn && person.years && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{person.years}</p>}
        </div>
      </div>
      {t.bnOnly && <BnOnlyNote />}
      <p lang={t.lang} className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-4">{t.extract}</p>
      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1">
        <DetailButton article={person} />
        <WikiLink url={t.url} />
      </div>
      {person.image && <Credit image={person.image} />}
    </article>
  );
};

export const LiteraryPeopleSection: React.FC = () => {
  const WIKI_HERITAGE = useHeritage();
  const { language } = useLanguage();
  const bn = language === 'bn';
  const [group, setGroup] = useState<HeritageGroup | 'all'>('literature');
  const people = WIKI_HERITAGE.people.filter((p) => group === 'all' || p.group === group);
  if (!WIKI_HERITAGE.people.length) return null;

  return (
    <section aria-labelledby="people-heading" className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h2 id="people-heading" className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
            {bn ? 'কবি, সাহিত্যিক ও শিল্পী' : 'Poets, writers & artists'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            {bn ? 'চর্যাপদের কাহ্নপাদ থেকে হুমায়ূন আহমেদ: নেত্রকোণার মাটির সাহিত্য ও সুরের মানুষেরা।' : 'From Kanhapa of the Charyapada to Humayun Ahmed: the writers and musicians of Netrokona.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label={bn ? 'ধরন বাছাই' : 'Filter by field'}>
          {GROUPS.map((g) => {
            const count = g.id === 'all' ? WIKI_HERITAGE.people.length : WIKI_HERITAGE.people.filter((p) => p.group === g.id).length;
            const active = group === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setGroup(g.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-sm font-semibold border transition ${
                  active
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                }`}
              >
                <g.icon className="w-4 h-4" aria-hidden="true" />
                {bn ? g.bn : g.en}
                <span className={`text-xs tabular-nums ${active ? 'text-emerald-100' : 'text-slate-400'}`}>{bn ? toBnDigits(count) : count}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {people.map((p) => <PersonCard key={p.title} person={p} />)}
      </div>
    </section>
  );
};

/* ---------------------------- Folk literature ---------------------------- */

const TopicCard: React.FC<{ topic: HeritageArticle }> = ({ topic }) => {
  const t = useArticleText(topic);
  return (
    <article className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden flex flex-col shadow-xs">
      {topic.image && (
        <figure>
          <img src={topic.image.url} alt={t.title} loading="lazy" className="w-full h-36 object-cover bg-slate-100 dark:bg-slate-800" />
          <figcaption className="px-4 pt-1"><Credit image={topic.image} /></figcaption>
        </figure>
      )}
      <div className="p-4 flex flex-col gap-2 flex-1">
        <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{t.title}</h3>
        {t.bnOnly && <BnOnlyNote />}
        <p lang={t.lang} className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-5">{t.extract}</p>
        <div className="mt-auto pt-1 flex flex-wrap items-center gap-x-3 gap-y-1"><DetailButton article={topic} /><WikiLink url={t.url} /></div>
      </div>
    </article>
  );
};

export const FolkLiteratureSection: React.FC = () => {
  const WIKI_HERITAGE = useHeritage();
  const { language } = useLanguage();
  const bn = language === 'bn';
  if (!WIKI_HERITAGE.literature.length) return null;
  return (
    <section aria-labelledby="literature-heading" className="space-y-5">
      <h2 id="literature-heading" className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
        {bn ? 'সাহিত্য ও লোকগানের ধারা' : 'Literature & folk-song traditions'}
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
        {WIKI_HERITAGE.literature.map((a) => <TopicCard key={a.title} topic={a} />)}
      </div>
    </section>
  );
};

/** Attribution line for everything above (CC BY-SA requires credit + licence). */
export const HeritageSourceNote: React.FC = () => {
  const WIKI_HERITAGE = useHeritage();
  const { language } = useLanguage();
  const bn = language === 'bn';
  return (
    <p className="text-xs text-slate-500 dark:text-slate-400">
      {bn ? 'তথ্য ও ছবি: ' : 'Text and photos: '}
      {WIKI_HERITAGE.sources.map((s, i) => (
        <React.Fragment key={s.url}>
          {i > 0 && ', '}
          <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-emerald-700">{s.label}</a>
        </React.Fragment>
      ))}
      {bn ? ' (বাংলা উইকিপিডিয়া), উইকিমিডিয়া কমন্স' : ' (Bangla Wikipedia), Wikimedia Commons'} · {WIKI_HERITAGE.licence}
      {WIKI_HERITAGE.fetchedAt && <> · {bn ? 'হালনাগাদ' : 'Updated'} {formatSourceDate(WIKI_HERITAGE.fetchedAt, language)}</>}
    </p>
  );
};
