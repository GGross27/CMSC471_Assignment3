// Loaders and selectors. No DOM and no D3, so the selectors run under node (see tests/data.test.js).
//
// loadAll() -> Promise<{ counties, zhvi, zori, rates, geo }>
// priceAt(fips, date)               -> number | null
// burdenAt(fips, date, rate, downPct) -> number | null
//
// File formats are documented in data/README.md and PLAN.md §4.5. `date` arguments are
// 'YYYY-MM-DD' strings; only the 'YYYY-MM' part is used, so '2021-01-15' finds the
// '2021-01-31' column. Every selector returns null (never 0, never NaN) when a value is
// missing, because gaps are common: 29% of ZHVI cells and 51% of ZORI cells are null.
//
// The selectors read a module-level index built by loadAll() (or setData() in tests), which
// keeps their signatures identical to the contract.

import { burden } from './finance.js';

let idx = null;

/** URL of a data file, resolved against this module so it works under any GitHub Pages subpath. */
const dataUrl = (path) => new URL(`../data/${path}`, import.meta.url);

async function fetchJson(path) {
  const res = await fetch(dataUrl(path));
  if (!res.ok) throw new Error(`Failed to load data/${path}: ${res.status} ${res.statusText}`);
  return res.json();
}

/** Fetch every data file and build the lookup indexes used by the selectors. */
export async function loadAll() {
  const [counties, zhvi, zori, rates, geo] = await Promise.all([
    fetchJson('processed/counties.json'),
    fetchJson('processed/zhvi.json'),
    fetchJson('processed/zori.json'),
    fetchJson('processed/rates.json'),
    fetchJson('geo/counties-10m.json'),
  ]);
  const data = { counties, zhvi, zori, rates, geo };
  setData(data);
  return data;
}

/** Build the indexes from already-loaded data. loadAll() calls this; tests call it directly. */
export function setData(data) {
  const { counties, zhvi, zori, rates } = data;
  const series = (s) => ({
    s,
    row: new Map(s.fips.map((f, i) => [f, i])),
    col: new Map(s.dates.map((d, j) => [d.slice(0, 7), j])),
  });
  idx = {
    data,
    county: new Map(counties.map((c) => [c.fips, c])),
    zhvi: series(zhvi),
    zori: series(zori),
    rateByMonth: new Map(rates.monthly.dates.map((d, i) => [d, rates.monthly.rate[i]])),
  };
}

function need() {
  if (!idx) throw new Error('Data not loaded: await loadAll() before calling selectors.');
  return idx;
}

function valueAt(series, fips, date) {
  const r = series.row.get(fips);
  const c = series.col.get(String(date).slice(0, 7));
  if (r === undefined || c === undefined) return null;
  return series.s.values[r][c] ?? null;
}

/** ZHVI home value in dollars for a county in a month, or null. */
export function priceAt(fips, date) {
  return valueAt(need().zhvi, fips, date);
}

/** ZORI monthly rent in dollars for a county in a month, or null (also null for counties with no rent file). */
export function rentAt(fips, date) {
  return valueAt(need().zori, fips, date);
}

/** ACS median household income (2020–2024 pooled, 2024 dollars), or null if suppressed or unmatched. */
export function incomeAt(fips) {
  return need().county.get(fips)?.income ?? null;
}

/** Monthly-average 30-year rate in percent for the month of `date`, or null. */
export function rateAt(date) {
  return need().rateByMonth.get(String(date).slice(0, 7)) ?? null;
}

/** Last ZHVI date, e.g. '2026-10-31'. */
export function latestDate() {
  const d = need().data.zhvi.dates;
  return d[d.length - 1];
}

/**
 * Annual P&I as a share of income for one county, or null if the price or income is missing.
 * @param {string} fips
 * @param {string} date     'YYYY-MM-DD'
 * @param {number} rate     percent, e.g. 7.25
 * @param {number} downPct  fraction, e.g. 0.20
 */
export function burdenAt(fips, date, rate, downPct) {
  const price = priceAt(fips, date);
  const income = incomeAt(fips);
  if (price === null || income === null) return null;
  const b = burden(price, income, rate, downPct);
  return Number.isFinite(b) ? b : null;
}

/**
 * Bulk helper for views that recolor every county on each slider tick.
 * Returns a Float64Array aligned with counties.json (NaN where the price is missing),
 * so a view can loop over it without a Map lookup per county.
 */
export function priceColumn(date) {
  const { data, zhvi } = need();
  const c = zhvi.col.get(String(date).slice(0, 7));
  const out = new Float64Array(data.counties.length).fill(NaN);
  if (c === undefined) return out;
  // zhvi.json rows follow counties.json order (asserted by scripts/validate_data.py)
  for (let i = 0; i < out.length; i++) {
    const v = data.zhvi.values[i][c];
    if (v !== null) out[i] = v;
  }
  return out;
}
