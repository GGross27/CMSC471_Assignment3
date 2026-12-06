// County choropleth: monthly principal-and-interest payment as a share of median household income.
//
// View contract (PLAN.md §4.6): init(container, data, store) -> { destroy() }
// Reads  : store.date, rate, downPct, threshold, selected, brushed
// Writes : store.selected (click a county; click it again to clear)
// Uses the globals `d3` and `topojson` loaded by index.html.
//
// Encoding: fill = burden = 12 * payment / income, on a diverging scale centered on
// store.threshold (the 30% rule of thumb). Blue = below the line, red = above it (ColorBrewer
// RdBu, a colorblind-safe diverging ramp). The domain is [threshold/3, threshold, 2*threshold],
// so with the default 0.30 it runs 10% .. 30% .. 60% and is clamped beyond that.
// A county with no price or no income gets a grey hatch pattern, which no data value can produce.
//
// Rendering: SVG, one <path> per county. A recolor sets `fill` on ~3,100 nodes via a 128-step
// color lookup table and skips nodes whose color did not change; it is coalesced to one pass per
// animation frame. The duration of the last pass is exposed as container.dataset.lastRecolorMs.
//
// store.metric: only 'burden' is drawn so far; 'price' | 'income' | 'rent' are still to do.

import { priceColumn } from '../data.js';
import { burden, monthlyPayment } from '../finance.js';

const W = 975, H = 610;            // viewBox that geoAlbersUsa().scale(1300) is designed for
const LUT_SIZE = 128;
const NO_DATA_FILL = 'url(#nodata-hatch)';
const CT_NOTE = 'Not available: the 2024 ACS reports Connecticut by planning region, not by county.';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (x) => `$${Math.round(x).toLocaleString('en-US')}`;
const pct1 = (x) => `${(x * 100).toFixed(1)}%`;
const monthYear = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

export function init(container, data, store) {
  const { counties, geo } = data;
  const fipsIndex = new Map(counties.map((c, i) => [c.fips, i]));
  const incomes = counties.map((c) => c.income); // null where suppressed or unmatched

  // ---- geometry: drop Puerto Rico (geoAlbersUsa does not project it) ----
  const stateNames = new Map(geo.objects.states.geometries.map((g) => [g.id, g.properties.name]));
  const features = topojson.feature(geo, geo.objects.counties).features.filter((f) => !f.id.startsWith('72'));
  const cells = features.map((f) => ({
    id: f.id,
    i: fipsIndex.has(f.id) ? fipsIndex.get(f.id) : -1, // -1: a shape with no Zillow county
    name: f.properties.name,
    state: stateNames.get(f.id.slice(0, 2)),
    fill: null,
  }));
  const projection = d3.geoAlbersUsa().scale(1300).translate([W / 2, H / 2]);
  const path = d3.geoPath(projection);

  // ---- DOM ----
  container.replaceChildren();
  const summary = document.createElement('p');
  summary.className = 'map-summary';
  summary.setAttribute('aria-live', 'polite');
  const svg = d3.select(container).append('svg')
    .attr('viewBox', `0 0 ${W} ${H}`)
    .attr('role', 'img')
    .attr('aria-label', 'Map of U.S. counties colored by monthly mortgage payment as a share of median household income');
  container.insertBefore(summary, svg.node());
  const legendSvg = d3.select(container).append('svg').attr('class', 'map-legend').attr('viewBox', '0 0 660 74').style('max-width', '660px');
  const tooltip = document.createElement('div');
  tooltip.className = 'map-tooltip';
  tooltip.hidden = true;
  tooltip.setAttribute('role', 'tooltip');
  container.appendChild(tooltip);

  svg.append('defs').html(`
    <pattern id="nodata-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">
      <rect width="5" height="5" style="fill:var(--color-no-data-fill)"/>
      <line x1="0" y1="0" x2="0" y2="5" style="stroke:var(--color-no-data-stroke)" stroke-width="1.4"/>
    </pattern>`);
  const countyG = svg.append('g').attr('class', 'map-counties');
  const nodes = countyG.selectAll('path').data(cells).join('path').attr('d', (d, k) => path(features[k])).nodes();
  svg.append('path').attr('class', 'map-states')
    .attr('d', path(topojson.mesh(geo, geo.objects.states, (a, b) => a !== b)));

  // ---- color scale + lookup table ----
  let lut = [], lo = 0, hi = 1;
  function buildScale(threshold) {
    lo = threshold / 3; hi = threshold * 2;
    const scale = d3.scaleDiverging([lo, threshold, hi], (t) => d3.interpolateRdBu(1 - t)).clamp(true);
    lut = Array.from({ length: LUT_SIZE }, (_, k) => scale(lo + ((hi - lo) * k) / (LUT_SIZE - 1)));
    return scale;
  }
  let scale = buildScale(store.get().threshold);
  const colorFor = (b) => lut[Math.max(0, Math.min(LUT_SIZE - 1, Math.round(((b - lo) / (hi - lo)) * (LUT_SIZE - 1))))];

  // ---- recolor ----
  let prices = priceColumn(store.get().date);
  let pricesDate = store.get().date;
  const burdens = new Float64Array(counties.length); // NaN where price or income is missing
  let frame = 0;

  function recolor() {
    frame = 0;
    tipCell = null; // rebuild an open tooltip on the next pointer move
    const t0 = performance.now();
    const { date, rate, downPct, threshold } = store.get();
    if (date !== pricesDate) { prices = priceColumn(date); pricesDate = date; }
    let over = 0, valid = 0;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k].i;
      let fill = NO_DATA_FILL;
      if (i >= 0) {
        const b = incomes[i] === null ? NaN : burden(prices[i], incomes[i], rate, downPct);
        burdens[i] = b;
        if (b === b) { fill = colorFor(b); valid++; if (b > threshold) over++; }
      }
      if (cells[k].fill !== fill) { nodes[k].setAttribute('fill', fill); cells[k].fill = fill; }
    }
    renderSummary(over, valid);
    container.dataset.lastRecolorMs = (performance.now() - t0).toFixed(2);
  }
  const scheduleRecolor = () => { if (!frame) frame = requestAnimationFrame(recolor); };

  function renderSummary(over, valid) {
    const { date, rate, downPct, threshold, selected } = store.get();
    const line = valid === 0
      ? `No counties have both a home value and an income for ${monthYear(date)}.`
      : `In ${monthYear(date)}, at a ${rate.toFixed(2)}% rate and ${Math.round(downPct * 100)}% down, ` +
        `<strong>${over.toLocaleString()} of ${valid.toLocaleString()}</strong> counties with data (${pct1(over / valid)}) ` +
        `need more than ${Math.round(threshold * 100)}% of median household income for principal and interest.`;
    let sel = '';
    if (selected && fipsIndex.has(selected)) {
      const c = counties[fipsIndex.get(selected)], b = burdens[fipsIndex.get(selected)];
      sel = `<br><span class="selected-line">Selected: ${esc(c.name)}, ${esc(c.state)}` +
        `${b === b ? ` &middot; ${pct1(b)} of income` : ' &middot; no payment-to-income value'}. Click it again to clear.</span>`;
    }
    summary.innerHTML = line + sel;
  }

  // ---- legend ----
  function renderLegend() {
    const { threshold } = store.get();
    const x0 = 30, bw = 400, y0 = 24, bh = 14;
    const xOf = (v) => x0 + ((v - lo) / (hi - lo)) * bw;
    const stops = d3.range(0, 11).map((k) => `<stop offset="${k * 10}%" stop-color="${scale(lo + ((hi - lo) * k) / 10)}"/>`).join('');
    const ticks = [lo, (lo + threshold) / 2, threshold, (threshold + hi) / 2, hi];
    legendSvg.html(`
      <defs><linearGradient id="legend-grad">${stops}</linearGradient></defs>
      <text class="legend-title" x="${x0}" y="14">Monthly principal &amp; interest as % of median household income</text>
      <rect x="${x0}" y="${y0}" width="${bw}" height="${bh}" fill="url(#legend-grad)" style="stroke:var(--color-county-stroke)"/>
      ${ticks.map((v, k) => `<line x1="${xOf(v)}" x2="${xOf(v)}" y1="${y0 + bh}" y2="${y0 + bh + 4}" stroke="currentColor"/>
        <text x="${xOf(v)}" y="${y0 + bh + 17}" text-anchor="middle">${k === 0 ? '≤' : k === 4 ? '≥' : ''}${Math.round(v * 100)}%</text>`).join('')}
      <line x1="${xOf(threshold)}" x2="${xOf(threshold)}" y1="${y0 - 5}" y2="${y0 + bh}" style="stroke:var(--color-threshold)" stroke-width="2"/>
      <text x="${xOf(threshold)}" y="${y0 + bh + 31}" text-anchor="middle" font-weight="600">${Math.round(threshold * 100)}% rule of thumb</text>
      <rect x="${x0 + bw + 50}" y="${y0 - 2}" width="22" height="16" fill="${NO_DATA_FILL}" style="stroke:var(--color-county-stroke)"/>
      <text x="${x0 + bw + 78}" y="${y0 + 10}">No data</text>
      <text x="${x0 + bw + 50}" y="${y0 + 31}">missing price or income</text>`);
  }

  // ---- tooltip ----
  let tipCell = null;
  function tooltipHtml(cell) {
    const { date, rate, downPct, threshold } = store.get();
    const c = cell.i >= 0 ? counties[cell.i] : null;
    const title = c ? `${c.name}, ${c.state}` : `${cell.name}, ${cell.state ?? ''}`;
    if (!c) {
      return `<div class="tt-name">${esc(title)}</div><div class="missing">No Zillow home value for this county, so it is not shown.</div>`;
    }
    const price = prices[cell.i], inc = incomes[cell.i], b = burdens[cell.i];
    const hasPrice = price === price;
    const rows = [
      [`Home value (${monthYear(date)})`, hasPrice ? usd(price) : '<span class="missing">no value this month</span>'],
      ['Median household income', inc !== null ? usd(inc) : `<span class="missing">${c.state === 'CT' ? 'not available' : 'suppressed'}</span>`],
      [`Payment (${rate.toFixed(2)}%, ${Math.round(downPct * 100)}% down)`, hasPrice ? `${usd(monthlyPayment(price, rate, downPct))}/mo` : '<span class="missing">&mdash;</span>'],
      ['Payment ÷ income', b === b ? `<strong>${pct1(b)}</strong>` : '<span class="missing">cannot compute</span>'],
    ];
    const foot = [];
    if (inc === null) foot.push(c.state === 'CT' ? CT_NOTE : 'The Census Bureau suppressed this estimate.');
    if (b === b) foot.push(b > threshold ? `Above the ${Math.round(threshold * 100)}% line.` : `At or below the ${Math.round(threshold * 100)}% line.`);
    return `<div class="tt-name">${esc(title)}</div><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` +
      (foot.length ? `<div class="tt-foot">${foot.join(' ')}</div>` : '') + '<div class="tt-foot">Click to select.</div>';
  }
  function showTip(e) {
    const cell = e.target.__data__;
    if (!cell || !('id' in cell)) return hideTip();
    if (cell !== tipCell) { tooltip.innerHTML = tooltipHtml(cell); tipCell = cell; }
    tooltip.hidden = false;
    const box = container.getBoundingClientRect();
    let x = e.clientX - box.left + 14, y = e.clientY - box.top + 14;
    if (x + tooltip.offsetWidth > box.width) x = e.clientX - box.left - tooltip.offsetWidth - 14;
    if (y + tooltip.offsetHeight > box.height) y = e.clientY - box.top - tooltip.offsetHeight - 14;
    tooltip.style.left = `${Math.max(0, x)}px`;
    tooltip.style.top = `${Math.max(0, y)}px`;
  }
  function hideTip() { tooltip.hidden = true; tipCell = null; }

  // ---- selection + brush ----
  function onClick(e) {
    const cell = e.target.__data__;
    if (!cell || cell.i < 0) return; // shapes without a county record cannot be selected
    const fips = counties[cell.i].fips;
    store.set({ selected: store.get().selected === fips ? null : fips });
  }
  let selectedNode = null;
  function applySelected() {
    selectedNode?.classList.remove('is-selected');
    const sel = store.get().selected;
    const k = sel ? cells.findIndex((c) => c.id === sel) : -1;
    selectedNode = k >= 0 ? nodes[k] : null;
    if (selectedNode) { selectedNode.classList.add('is-selected'); d3.select(selectedNode).raise(); }
    scheduleRecolor();
  }
  function applyBrush() {
    const brushed = store.get().brushed;
    for (let k = 0; k < cells.length; k++) {
      const dim = brushed && !(cells[k].i >= 0 && brushed.has(counties[cells[k].i].fips));
      nodes[k].style.opacity = dim ? '0.2' : '';
    }
  }

  svg.on('pointermove', showTip).on('pointerleave', hideTip).on('click', onClick);

  const offs = [
    store.on('date', scheduleRecolor),
    store.on('rate', scheduleRecolor),
    store.on('downPct', scheduleRecolor),
    store.on('threshold', () => { scale = buildScale(store.get().threshold); renderLegend(); tipCell = null; scheduleRecolor(); }),
    store.on('selected', applySelected),
    store.on('brushed', applyBrush),
  ];

  renderLegend();
  recolor();
  applySelected();
  applyBrush();

  return {
    destroy() {
      offs.forEach((off) => off());
      if (frame) cancelAnimationFrame(frame);
      container.replaceChildren();
    },
  };
}
