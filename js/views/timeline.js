// National and county affordability over time.
//
// View contract (PLAN.md §4.6): init(container, data, store) -> { destroy() }
// Reads: store.date, downPct, threshold, selected, compareDate.
// Writes: store.date only.
// Uses the global `d3` loaded by index.html.

import { burden } from '../finance.js';
import { nationalSeries } from '../timeseries.js';

const W = 960;
const H = 520;
const M = { top: 24, right: 24, bottom: 48, left: 58 };
const MAIN_H = 300;
const RATE_H = 110;

const monthYear = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const pct1 = (x) => `${(x * 100).toFixed(1)}%`;

export function init(container, data, store) {
  const dates = data.zhvi.dates;
  const countyByFips = new Map(data.counties.map((c) => [c.fips, c]));
  const zhviRowByFips = new Map(data.zhvi.fips.map((fips, i) => [fips, i]));
  const monthlyRateByMonth = new Map(
    data.rates.monthly.dates.map((date, i) => [date, data.rates.monthly.rate[i]])
  );

  container.replaceChildren();
  const summary = document.createElement('p');
  summary.className = 'timeline-summary';
  summary.setAttribute('aria-live', 'polite');
  container.appendChild(summary);

  const controls = document.createElement('div');
  controls.className = 'timeline-controls';
  const playButton = document.createElement('button');
  playButton.type = 'button';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  controls.appendChild(playButton);
  container.appendChild(controls);

  const svg = d3.select(container).append('svg')
    .attr('class', 'timeline-svg')
    .attr('viewBox', `0 0 ${W} ${H}`)
    .attr('role', 'img')
    .attr('aria-label', 'Time series of the share of counties over the payment-to-income threshold and the monthly 30-year mortgage rate');
  const tooltip = document.createElement('div');
  tooltip.className = 'timeline-tooltip';
  tooltip.hidden = true;
  tooltip.setAttribute('role', 'tooltip');
  container.appendChild(tooltip);

  const caption = document.createElement('div');
  caption.className = 'timeline-caption';
  const description = document.createElement('p');
  description.className = 'timeline-description';
  description.textContent =
    'This timeline compares national mortgage affordability with 30-year mortgage rates over time.';
  const notes = document.createElement('ul');
  notes.className = 'timeline-notes';
  caption.append(description, notes);
  container.appendChild(caption);

  const plotLeft = M.left;
  const plotRight = W - M.right;
  const mainTop = M.top;
  const mainBottom = mainTop + MAIN_H;
  const rateTop = mainBottom + 54;
  const rateBottom = rateTop + RATE_H;

  const parseDate = d3.utcParse('%Y-%m-%d');
  const dateExtent = [parseDate(dates[0]), parseDate(dates[dates.length - 1])];
  const x = d3.scaleUtc().domain(dateExtent).range([plotLeft, plotRight]);

  const yShare = d3.scaleLinear().domain([0, 1]).range([mainBottom, mainTop]);
  const yRate = d3.scaleLinear().domain([0, 1]).range([rateBottom, rateTop]);

  const defs = svg.append('defs');
  defs.append('clipPath').attr('id', 'timeline-main-clip')
    .append('rect').attr('x', plotLeft).attr('y', mainTop).attr('width', plotRight - plotLeft).attr('height', mainBottom - mainTop);
  defs.append('clipPath').attr('id', 'timeline-rate-clip')
    .append('rect').attr('x', plotLeft).attr('y', rateTop).attr('width', plotRight - plotLeft).attr('height', rateBottom - rateTop);

  svg.append('g').attr('class', 'timeline-main-grid');
  svg.append('g').attr('class', 'timeline-main-y-axis');
  svg.append('g').attr('class', 'timeline-x-axis');
  svg.append('g').attr('class', 'timeline-rate-y-axis');
  const seriesG = svg.append('g').attr('class', 'timeline-main-series').attr('clip-path', 'url(#timeline-main-clip)');
  const rateG = svg.append('g').attr('class', 'timeline-rate-series').attr('clip-path', 'url(#timeline-rate-clip)');
  const markerG = svg.append('g').attr('class', 'timeline-markers');
  const thresholdG = svg.append('g').attr('class', 'timeline-threshold');

  svg.append('text').attr('class', 'timeline-panel-label')
    .attr('x', plotLeft).attr('y', mainTop - 8).text('Counties over the 30% rule');
  svg.append('text').attr('class', 'timeline-panel-label')
    .attr('x', plotLeft).attr('y', rateTop - 8).text('Monthly 30-year mortgage rate');

  let series = null;
  let recomputeFrame = 0;
  let playInterval = null;
  let playing = false;
  let dragging = false;
  let dragPointerId = null;

  function recompute() {
    recomputeFrame = 0;
    const start = performance.now();
    const { downPct, threshold } = store.get();
    series = nationalSeries(data, { downPct, threshold });
    renderSeries();
    container.dataset.lastRenderMs = (performance.now() - start).toFixed(2);
  }
  function scheduleRecompute() {
    if (!recomputeFrame) recomputeFrame = requestAnimationFrame(recompute);
  }

  function renderAxes() {
    const rates = series.rate.filter((v) => v !== null);
    yRate.domain(d3.extent(rates).map((v, i, arr) => i === 0 ? Math.floor(v / 2) * 2 : Math.ceil(v / 2) * 2));
    if (!yRate.domain()[0] || yRate.domain()[0] === yRate.domain()[1]) yRate.domain([0, 10]);

    svg.select('.timeline-main-y-axis')
      .attr('transform', `translate(${plotLeft},0)`)
      .call(d3.axisLeft(yShare).ticks(5).tickFormat((d) => `${Math.round(d * 100)}%`));
    svg.select('.timeline-rate-y-axis')
      .attr('transform', `translate(${plotLeft},0)`)
      .call(d3.axisLeft(yRate).ticks(4).tickFormat((d) => `${d}%`));
    svg.select('.timeline-x-axis')
      .attr('transform', `translate(0,${rateBottom})`)
      .call(d3.axisBottom(x).ticks(d3.timeYear.every(5)).tickFormat(d3.utcFormat('%Y')));
  }

  function renderSeries() {
    renderAxes();
    const shareLine = d3.line()
      .defined((d, i) => d !== null && series.nValid[i] > 0)
      .x((d, i) => x(parseDate(dates[i])))
      .y((d) => yShare(d));
    seriesG.selectAll('.timeline-share-line').data([series.shareOver]).join('path')
      .attr('class', 'timeline-share-line')
      .attr('d', shareLine);

    const rateLine = d3.line()
      .defined((d) => d !== null)
      .x((d, i) => x(parseDate(dates[i])))
      .y((d) => yRate(d));
    rateG.selectAll('.timeline-rate-line').data([series.rate]).join('path')
      .attr('class', 'timeline-rate-line')
      .attr('d', rateLine);

    renderSelected();
    renderThreshold();
    renderMarkers();
    updateSummary();
  }

  function renderSelected() {
    seriesG.selectAll('.timeline-selected-line').remove();
    seriesG.selectAll('.timeline-selected-label').remove();
    const fips = store.get().selected;
    if (!fips) return;
    const county = countyByFips.get(fips);
    const row = zhviRowByFips.get(fips);
    if (!county || row === undefined) return;

    const { downPct } = store.get();
    const values = dates.map((date, i) => {
      const month = date.slice(0, 7);
      const rate = monthlyRateByMonth.get(month) ?? null;
      const price = data.zhvi.values[row][i];
      if (rate === null || !Number.isFinite(price) || !Number.isFinite(county.income) || county.income <= 0) return null;
      const value = burden(price, county.income, rate, downPct);
      return Number.isFinite(value) ? value : null;
    });

    const maxBurden = d3.max(values.filter((v) => v !== null));
    const selectedDomain = d3.scaleLinear()
      .domain([0, Math.max(store.get().threshold * 2, maxBurden || store.get().threshold * 2)])
      .range([mainBottom, mainTop]);
    const selectedLine = d3.line()
      .defined((d) => d !== null)
      .x((d, i) => x(parseDate(dates[i])))
      .y((d) => selectedDomain(d));
    seriesG.append('path')
      .attr('class', 'timeline-selected-line')
      .attr('d', selectedLine(values));

    const lastIndex = values.findLastIndex((v) => v !== null);
    if (lastIndex >= 0) {
      seriesG.append('text')
        .attr('class', 'timeline-selected-label')
        .attr('x', x(parseDate(dates[lastIndex])) - 4)
        .attr('y', selectedDomain(values[lastIndex]) - 6)
        .attr('text-anchor', 'end')
        .text(`${county.name}, ${county.state}`);
    }
  }

  function renderThreshold() {
    const threshold = store.get().threshold;
    const y = yShare(threshold);
    thresholdG.attr('transform', null).selectAll('*').remove();
    thresholdG.append('line')
      .attr('class', 'timeline-threshold-line')
      .attr('x1', plotLeft).attr('x2', plotRight)
      .attr('y1', y).attr('y2', y);
    thresholdG.append('text')
      .attr('class', 'timeline-threshold-label')
      .attr('x', plotRight).attr('y', y - 6).attr('text-anchor', 'end')
      .text(`${Math.round(threshold * 100)}% rule of thumb`);
  }

  function updateSummary() {
    const { date, downPct, threshold } = store.get();
    const i = dates.indexOf(date);
    if (i < 0 || !series) return;
    const share = series.shareOver[i];
    const nValid = series.nValid[i];
    const rate = series.rate[i];
    if (share === null || nValid === 0) {
      summary.innerHTML = `In ${monthYear(date)}, no counties have enough home value and income data for this estimate.`;
      return;
    }
    summary.innerHTML =
      `In ${monthYear(date)} at a ${rate === null ? 'missing' : rate.toFixed(2) + '%'} rate and ` +
      `${Math.round(downPct * 100)}% down, <strong>${pct1(share)}</strong> of ${nValid.toLocaleString()} counties with data ` +
      `needed more than ${Math.round(threshold * 100)}% of income.`;
  }

  function renderMarkers() {
    markerG.selectAll('*').remove();
    const date = store.get().date;
    const compareDate = store.get().compareDate;
    markerG.append('line')
      .attr('class', 'timeline-current-marker')
      .attr('x1', x(parseDate(date))).attr('x2', x(parseDate(date)))
      .attr('y1', mainTop).attr('y2', rateBottom);
    markerG.append('circle')
      .attr('class', 'timeline-current-marker-dot')
      .attr('cx', x(parseDate(date))).attr('cy', mainTop).attr('r', 4);

    if (compareDate && dates.includes(compareDate)) {
      const cx = x(parseDate(compareDate));
      markerG.append('line')
        .attr('class', 'timeline-compare-marker')
        .attr('x1', cx).attr('x2', cx)
        .attr('y1', mainTop).attr('y2', rateBottom);
      markerG.append('text')
        .attr('class', 'timeline-compare-label')
        .attr('x', cx + 5).attr('y', rateBottom - 4)
        .text(`Compare: ${monthYear(compareDate)}`);
    }
  }

  function nearestDate(clientX) {
    const rect = svg.node().getBoundingClientRect();
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const target = x.invert(svgX);
    let low = 0, high = dates.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (+parseDate(dates[mid]) < +target) low = mid + 1;
      else high = mid;
    }
    if (low > 0) {
      const before = +parseDate(dates[low - 1]);
      const after = +parseDate(dates[low]);
      if (Math.abs(before - +target) <= Math.abs(after - +target)) low--;
    }
    return dates[low];
  }

  function setDateFromIndex(index) {
    const next = Math.max(0, Math.min(dates.length - 1, index));
    store.set({ date: dates[next] });
  }

  function showTooltip(clientX) {
    if (!series) return;
    const date = nearestDate(clientX);
    const i = dates.indexOf(date);
    if (i < 0) return;
    const share = series.shareOver[i];
    const rate = series.rate[i];
    tooltip.innerHTML =
      `<div class="tt-name">${monthYear(date)}</div>` +
      `<dl><dt>Mortgage rate</dt><dd>${rate === null ? 'No data' : rate.toFixed(2) + '%'}</dd>` +
      `<dt>Share over threshold</dt><dd>${share === null ? 'No data' : pct1(share)}</dd>` +
      `<dt>Counties with data</dt><dd>${series.nValid[i].toLocaleString()}</dd></dl>`;
    tooltip.hidden = false;
    const box = container.getBoundingClientRect();
    const rect = svg.node().getBoundingClientRect();
    let left = clientX - box.left + 14;
    let top = rect.top - box.top + M.top + 10;
    if (left + tooltip.offsetWidth > box.width) left = clientX - box.left - tooltip.offsetWidth - 14;
    tooltip.style.left = `${Math.max(0, left)}px`;
    tooltip.style.top = `${Math.max(0, top)}px`;
  }
  function hideTooltip() {
    tooltip.hidden = true;
  }

  const scrubber = svg.append('rect')
    .attr('class', 'timeline-scrubber')
    .attr('x', plotLeft).attr('y', mainTop)
    .attr('width', plotRight - plotLeft).attr('height', rateBottom - mainTop)
    .attr('tabindex', 0)
    .attr('role', 'slider')
    .attr('aria-label', 'Current chart month')
    .attr('aria-valuemin', 1)
    .attr('aria-valuemax', dates.length)
    .attr('aria-valuetext', monthYear(store.get().date));
  const updateScrubberAria = () => {
    const i = dates.indexOf(store.get().date);
    scrubber.attr('aria-valuenow', i >= 0 ? i + 1 : 1)
      .attr('aria-valuetext', monthYear(store.get().date));
  };

  scrubber.on('pointermove', (event) => {
    if (dragging && event.pointerId === dragPointerId) {
      store.set({ date: nearestDate(event.clientX) });
    }
    showTooltip(event.clientX);
  })
    .on('pointerleave', hideTooltip)
    .on('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      dragging = true;
      dragPointerId = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      store.set({ date: nearestDate(event.clientX) });
    });
  function endDrag(event) {
    if (!dragging || event.pointerId !== dragPointerId) return;
    dragging = false;
    dragPointerId = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }
  scrubber.on('pointerup', endDrag).on('pointercancel', endDrag);
  scrubber.on('keydown', (event) => {
    const i = dates.indexOf(store.get().date);
    let next = i;
    if (event.key === 'ArrowLeft') next = i - 1;
    else if (event.key === 'ArrowRight') next = i + 1;
    else if (event.key === 'PageUp') next = i - 12;
    else if (event.key === 'PageDown') next = i + 12;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = dates.length - 1;
    else return;
    event.preventDefault();
    setDateFromIndex(next);
  });

  function stopPlay() {
    if (playInterval !== null) {
      clearInterval(playInterval);
      playInterval = null;
    }
    playing = false;
    syncPlayButton();
  }
  function syncPlayButton() {
    if (reducedMotion.matches) {
      playButton.textContent = 'Step one month';
      playButton.setAttribute('aria-label', 'Step the current month forward one month');
    } else {
      playButton.textContent = playing ? 'Pause' : 'Play';
      playButton.setAttribute('aria-label', playing ? 'Pause timeline animation' : 'Play timeline animation');
    }
  }
  function stepForward() {
    const i = dates.indexOf(store.get().date);
    if (i < dates.length - 1) store.set({ date: dates[i + 1] });
  }
  function togglePlay() {
    if (reducedMotion.matches) {
      stepForward();
      if (dates.indexOf(store.get().date) === dates.length - 1) stopPlay();
      return;
    }
    if (playing) {
      stopPlay();
      return;
    }
    if (dates.indexOf(store.get().date) === dates.length - 1) store.set({ date: dates[0] });
    playing = true;
    syncPlayButton();
    playInterval = setInterval(() => {
      const i = dates.indexOf(store.get().date);
      if (i >= dates.length - 1) stopPlay();
      else store.set({ date: dates[i + 1] });
    }, 150);
  }
  playButton.addEventListener('click', togglePlay);

  function onMotionChange() {
    if (reducedMotion.matches) stopPlay();
    syncPlayButton();
  }
  if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', onMotionChange);

  const offs = [
    store.on('date', () => { renderMarkers(); updateSummary(); updateScrubberAria(); }),
    store.on('downPct', () => { scheduleRecompute(); }),
    store.on('threshold', () => { scheduleRecompute(); }),
    store.on('selected', () => { renderSelected(); }),
    store.on('compareDate', () => { renderMarkers(); }),
  ];

  recompute();
  updateScrubberAria();
  syncPlayButton();

  const nValid = series.nValid.filter((n) => n > 0);
  const coverage = nValid.length
    ? `Counties with enough data range from ${Math.min(...nValid).toLocaleString()} to ${Math.max(...nValid).toLocaleString()} per month.`
    : 'No months contain enough county data for the national estimate.';
  const noteText = [
    'Solid line: share of counties with data whose estimated mortgage payment exceeds the selected income threshold. Dashed line in the lower panel: monthly-average 30-year mortgage rate.',
    'The horizontal rule marks the selected threshold. A selected county appears as a dotted line; missing values are shown as gaps.',
    'Drag or click either chart panel to move the blue month marker. With the chart focused, use Left/Right for one month, Page Up/Down for 12 months, or Home/End to jump to the beginning or end. Play advances automatically; the comparison marker is read-only.',
    'Caveats: dollars are nominal; the 2020–2024 pooled income estimate is applied to every month; payments include principal and interest only.',
    coverage,
  ];
  notes.replaceChildren(...noteText.map((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));

  return {
    destroy() {
      offs.forEach((off) => off());
      if (recomputeFrame) cancelAnimationFrame(recomputeFrame);
      stopPlay();
      playButton.removeEventListener('click', togglePlay);
      if (reducedMotion.removeEventListener) reducedMotion.removeEventListener('change', onMotionChange);
      scrubber.on('pointermove', null).on('pointerleave', null).on('pointerdown', null)
        .on('pointerup', null).on('pointercancel', null).on('keydown', null);
      container.replaceChildren();
    },
  };
}
