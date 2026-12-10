// Pure time-series calculations: no DOM, no D3, no I/O.

import { burden } from './finance.js';

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Build national monthly shares and burden summaries.
 * @param {object} data loaded county, ZHVI and mortgage-rate data
 * @param {{downPct:number, threshold:number}} options
 * @returns {{dates:string[], shareOver:number[], nValid:number[], medianBurden:(number|null)[], rate:(number|null)[]}}
 */
export function nationalSeries(data, { downPct, threshold }) {
  const { dates, fips, values } = data.zhvi;
  const rowByFips = new Map(fips.map((countyFips, i) => [countyFips, i]));
  const rateByMonth = new Map(data.rates.monthly.dates.map((d, i) => [d, data.rates.monthly.rate[i]]));

  const shareOver = new Array(dates.length).fill(null);
  const nValid = new Array(dates.length).fill(0);
  const medianBurden = new Array(dates.length).fill(null);
  const rate = new Array(dates.length).fill(null);

  for (let j = 0; j < dates.length; j++) {
    const month = dates[j].slice(0, 7);
    const monthRate = rateByMonth.get(month) ?? null;
    rate[j] = monthRate;

    let over = 0;
    let valid = 0;
    const burdens = [];
    if (monthRate !== null) {
      for (const county of data.counties) {
        const income = county.income;
        const row = rowByFips.get(county.fips);
        if (row === undefined || !Number.isFinite(income) || income <= 0) continue;
        const price = values[row][j];
        if (!Number.isFinite(price)) continue;
        const value = burden(price, income, monthRate, downPct);
        if (!Number.isFinite(value)) continue;
        valid++;
        burdens.push(value);
        if (value > threshold) over++;
      }
    }

    nValid[j] = valid;
    shareOver[j] = valid === 0 ? null : over / valid;
    medianBurden[j] = median(burdens);
  }

  return { dates: [...dates], shareOver, nValid, medianBurden, rate };
}
