import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Home, ZoomIn, ZoomOut, RefreshCw, MapPin, ExternalLink } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { PLACES_DATA } from '../../data/places';
import type { UnionInfo } from '../../types';
import { formatNumber } from '../../lib/format';
import { aspectOf, makeProjection, projectRings, mapTheme, pointInRings, MARKER_COLORS } from './geo';

type Ring = [number, number][];
/** Official village list of a union (Union Parishad portal), written by scraper/node/union_villages.mjs */
interface PortalVillages { url: string; villages: { bn: string; population?: number }[] }

// One file per upazila, fetched only when a union of it is opened.
const SETTLEMENT_FILES = import.meta.glob<{ default: Record<string, Ring[]> }>('../../data/geo/settlements/*.json');
const VILLAGE_FILES = import.meta.glob<{ default: Record<string, PortalVillages> }>('../../data/geo/villages/*.json');
const loadFile = async <T,>(files: Record<string, () => Promise<{ default: T }>>, dir: string, upazilaId: string, empty: T): Promise<T> => {
  const load = files[`../../data/geo/${dir}/${upazilaId}.json`];
  return load ? (await load()).default : empty;
};

/** Result of one load, tagged with the request it answers (`upazilaId#attempt`); anything else means "loading". */
type LoadResult =
  | { key: string; status: 'error' }
  | { key: string; status: 'ready'; settlements: Record<string, Ring[]>; villages: Record<string, PortalVillages> };
const NO_RINGS: Ring[] = [];

const VIEW_W = 820;
const norm = (s: string) => s.normalize('NFC').replace(/\s+/g, '').replace(/গ্রাম$/, '');
const isBangla = (s: string) => /[ঀ-৿]/.test(s);

/** Close-up of one union: its boundary, every LGED settlement footprint, mapped villages and the full village list. */
export const UnionVillageMap: React.FC<{ union: UnionInfo }> = ({ union }) => {
  const { language } = useLanguage();
  const { theme } = useTheme();
  const bn = language === 'bn';
  const isDark = theme === 'dark';
  const t = mapTheme(isDark);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [hovered, setHovered] = useState<string | null>(null);
  const requestKey = `${union.upazilaId}#${attempt}`;

  useEffect(() => {
    let live = true;
    Promise.all([
      loadFile(SETTLEMENT_FILES, 'settlements', union.upazilaId, {} as Record<string, Ring[]>),
      // The village list is optional: a missing/broken file must not break the map.
      loadFile(VILLAGE_FILES, 'villages', union.upazilaId, {} as Record<string, PortalVillages>).catch(() => ({})),
    ]).then(
      ([settlements, villages]) => live && setResult({ key: requestKey, status: 'ready', settlements, villages }),
      () => live && setResult({ key: requestKey, status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [union.upazilaId, requestKey]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  const current = result?.key === requestKey ? result : null;
  const state = { status: current?.status ?? 'loading' } as const;
  const ready = current?.status === 'ready' ? current : null;
  const settlements = ready ? ready.settlements[union.sourceName] ?? NO_RINGS : null;
  const portal = ready?.villages[union.sourceName];

  const viewH = Math.round(Math.min(760, Math.max(420, VIEW_W / aspectOf(union.rings))));
  const { project, outline } = useMemo(() => {
    const p = makeProjection(union.rings, VIEW_W, viewH, 30);
    return { project: p, outline: projectRings(union.rings, p).path };
  }, [union.rings, viewH]);
  const footprintPath = useMemo(() => (settlements ?? []).map((r) => projectRings([r], project).path).join(''), [settlements, project]);
  const places = PLACES_DATA.filter((p) => p.upazilaId === union.upazilaId && pointInRings([p.coordinates.lng, p.coordinates.lat], union.rings));

  // Points on the map: OpenStreetMap villages. The label prefers the official Bangla spelling.
  const mapped = union.villages.map((v) => ({
    key: v.nameBn,
    label: bn ? (isBangla(v.nameBn) ? v.nameBn : v.name) : isBangla(v.name) ? v.nameBn : v.name,
    coordinates: v.coordinates,
  }));
  const mappedKeys = new Set(mapped.filter((m) => isBangla(m.key)).map((m) => norm(m.key)));
  // Full list: official portal villages (+ population), then OSM-only names.
  const list = [
    ...(portal?.villages ?? []).map((v) => ({ key: v.bn, name: v.bn, population: v.population, onMap: mappedKeys.has(norm(v.bn)) })),
    ...mapped
      .filter((m) => !(portal?.villages ?? []).some((v) => norm(v.bn) === norm(m.key)))
      .map((m) => ({ key: m.key, name: m.label, population: undefined, onMap: true })),
  ];
  const highlight = hovered ? norm(hovered) : null;

  // Zoom keeps the centre fixed by shrinking the viewBox around it.
  const w = VIEW_W / zoom;
  const h = viewH / zoom;
  const viewBox = `${(VIEW_W - w) / 2} ${(viewH - h) / 2} ${w} ${h}`;
  const name = bn ? union.nameBn : union.name;
  const settlementFill = isDark ? '#a3e635' : '#4d7c0f'; // lime: built-up land, distinct from the teal density ramp
  const textFill = isDark ? '#f8fafc' : '#0f172a';
  const halo = isDark ? '#0f172a' : '#ffffff';

  return (
    <section className={`p-4 sm:p-5 rounded-3xl border shadow-sm ${t.card}`}>
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <h3 className="text-base font-extrabold flex items-center gap-2">
          <Home className="w-4 h-4 text-lime-600" />
          {bn ? `${name}: গ্রাম ও বসতির মানচিত্র` : `${name}: villages & settlements`}
        </h3>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setZoom((z) => Math.min(4, z * 1.5))} className={`p-1.5 rounded-md border ${t.chip} ${t.chipHover}`} title={bn ? 'জুম ইন' : 'Zoom in'} aria-label={bn ? 'জুম ইন' : 'Zoom in'}>
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setZoom((z) => Math.max(1, z / 1.5))} className={`p-1.5 rounded-md border ${t.chip} ${t.chipHover}`} title={bn ? 'জুম আউট' : 'Zoom out'} aria-label={bn ? 'জুম আউট' : 'Zoom out'}>
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="relative">
        <svg viewBox={viewBox} className="w-full h-auto max-h-[620px]" xmlns="http://www.w3.org/2000/svg" role="img" aria-label={bn ? `${name} ইউনিয়নের গ্রাম মানচিত্র` : `Village map of ${name}`}>
          <path d={outline} fill={isDark ? '#0f2e2a' : '#ecfdf5'} stroke={isDark ? '#5eead4' : '#0f766e'} strokeWidth={2.5 / zoom} strokeLinejoin="round" />
          {settlements && settlements.length > 0 && (
            <path d={footprintPath} fill={settlementFill} fillOpacity={0.55} stroke={settlementFill} strokeWidth={0.6 / zoom} />
          )}

          {places.map((p) => {
            const [x, y] = project([p.coordinates.lng, p.coordinates.lat]);
            return (
              <g key={p.id}>
                <title>{bn ? p.nameBn : p.name}</title>
                <circle cx={x} cy={y} r={7 / zoom} fill={MARKER_COLORS.place} stroke="#fff" strokeWidth={2 / zoom} />
              </g>
            );
          })}

          {mapped.map((v) => {
            const [x, y] = project([v.coordinates.lng, v.coordinates.lat]);
            const on = highlight !== null && norm(v.key) === highlight;
            return (
              <g key={v.key} onMouseEnter={() => setHovered(v.key)} onMouseLeave={() => setHovered(null)}>
                <circle cx={x} cy={y} r={(on ? 7 : 4.5) / zoom} fill={on ? '#dc2626' : textFill} stroke={halo} strokeWidth={1.5 / zoom} />
                <text
                  x={x + 8 / zoom}
                  y={y}
                  dominantBaseline="middle"
                  fontSize={(on ? 15 : 13) / zoom}
                  fontWeight={700}
                  fill={on ? '#dc2626' : textFill}
                  stroke={halo}
                  strokeWidth={3 / zoom}
                  style={{ paintOrder: 'stroke', fontFamily: 'inherit' }}
                >
                  {v.label}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Status overlays (outside the SVG so they stay readable at any zoom) */}
        {state.status === 'loading' && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none" role="status">
            <span className={`px-3 py-1.5 rounded-lg text-sm font-semibold shadow ${t.card}`}>{bn ? 'বসতির মানচিত্র লোড হচ্ছে…' : 'Loading settlements…'}</span>
          </div>
        )}
        {state.status === 'error' && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className={`px-4 py-3 rounded-xl text-sm shadow flex items-center gap-3 ${t.card}`} role="alert">
              {bn ? 'বসতির তথ্য লোড করা যায়নি।' : 'Could not load the settlement data.'}
              <button type="button" onClick={retry} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-xs font-bold">
                <RefreshCw className="w-3.5 h-3.5" /> {bn ? 'আবার চেষ্টা' : 'Retry'}
              </button>
            </div>
          </div>
        )}
        {ready && settlements?.length === 0 && (
          <p className={`absolute top-2 left-2 right-2 sm:right-auto px-3 py-1.5 rounded-lg text-xs shadow ${t.card}`}>
            {bn ? 'এই ইউনিয়নের বসতির সীমানা এলজিইডি তথ্যে নেই।' : 'LGED has no settlement footprints for this union.'}
          </p>
        )}
      </div>

      <div className={`mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] ${t.muted}`}>
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm" style={{ backgroundColor: settlementFill, opacity: 0.7 }} />{bn ? `বসতি এলাকা (${formatNumber(union.settlementCount, bn)}টি)` : `Settlement areas (${union.settlementCount})`}</span>
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-slate-900 dark:bg-slate-100" />{bn ? 'মানচিত্রে অবস্থানসহ গ্রাম' : 'Village with known location'}</span>
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: MARKER_COLORS.place }} />{bn ? 'দর্শনীয় স্থান' : 'Tourist spot'}</span>
      </div>

      {/* Every village of the union, by name */}
      {ready && (
        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700 space-y-2">
          <h4 className="text-sm font-extrabold">
            {bn ? `গ্রামের তালিকা (${formatNumber(list.length, bn)}টি)` : `Villages (${list.length})`}
          </h4>
          {list.length ? (
            <ul className="flex flex-wrap gap-1.5" lang="bn">
              {list.map((v) => (
                <li key={v.key}>
                  <button
                    type="button"
                    onMouseEnter={() => v.onMap && setHovered(v.key)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => v.onMap && setHovered(v.key)}
                    onBlur={() => setHovered(null)}
                    onClick={() => v.onMap && setHovered((h) => (h === v.key ? null : v.key))}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold ${t.chip} ${v.onMap ? t.chipHover : 'cursor-default'} ${
                      highlight !== null && norm(v.key) === highlight ? 'ring-2 ring-red-500' : ''
                    }`}
                    title={v.onMap ? (bn ? 'মানচিত্রে দেখুন' : 'Show on map') : undefined}
                  >
                    {v.onMap && <MapPin className="w-3 h-3 text-red-600" aria-hidden="true" />}
                    {v.name}
                    {v.population != null && <span className={`font-normal tabular-nums ${t.muted}`}>{formatNumber(v.population, bn)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={`text-xs ${t.muted}`}>{bn ? 'এই ইউনিয়নের গ্রামের নাম এখনো সংগ্রহ করা যায়নি।' : 'Village names for this union are not available yet.'}</p>
          )}
          {list.some((v) => v.population != null) && (
            <p className={`text-[11px] ${t.muted}`}>{bn ? 'সংখ্যা = গ্রামের জনসংখ্যা (আদমশুমারি ২০১১)।' : 'Numbers = village population (Census 2011).'}</p>
          )}
        </div>
      )}

      <p className={`mt-2 text-[11px] ${t.muted}`}>
        {bn ? 'বসতির সীমানা: এলজিইডি (HDX "Bangladesh - Settlements")। গ্রামের অবস্থান: © OpenStreetMap contributors (ODbL)।' : 'Settlement footprints: LGED (HDX "Bangladesh - Settlements"). Village locations: © OpenStreetMap contributors (ODbL).'}
        {portal && (
          <>
            {' '}
            <a href={portal.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline hover:text-emerald-700">
              {bn ? 'গ্রামের তালিকা: ইউনিয়ন পরিষদ তথ্য বাতায়ন' : 'Village list: Union Parishad portal'}
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </>
        )}
      </p>
    </section>
  );
};
