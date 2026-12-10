// Rent versus buy: monthly rent compared with modeled mortgage principal and interest by county.
//
// View contract (PLAN.md §4.6): init(container, data, store) -> { destroy() }
// Reads: store.date, rate, downPct, selected, brushed.
// Writes: store.selected (select a county) and store.brushed (drag in brush mode).
// Uses the global `d3` loaded by index.html.

import { monthlyPayment } from '../finance.js';

const W = 660;
const H = 650;
const PLOT_X = 88;
const PLOT_Y = 48;
const PLOT_SIZE = 520;
const PLOT_RIGHT = PLOT_X + PLOT_SIZE;
const PLOT_BOTTOM = PLOT_Y + PLOT_SIZE;
let nextClipId = 0;

const monthYear = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const currency = (value) => `$${Math.round(value).toLocaleString('en-US')}`;
const compactCurrency = (value) => {
  if (value >= 1000000) return `$${(value / 1000000).toFixed(1)}m`;
  if (value >= 1000) return `$${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`;
  return currency(value);
};
const median = (values) => d3.median(values.filter(Number.isFinite));

export function init(container, data, store) {
  const { counties, zhvi, zori } = data;
  const zhviRowByFips = new Map(zhvi.fips.map((fips, i) => [fips, i]));
  const zoriRowByFips = new Map(zori.fips.map((fips, i) => [fips, i]));
  const zhviColumnByMonth = new Map(zhvi.dates.map((date, i) => [date.slice(0, 7), i]));
  const zoriColumnByMonth = new Map(zori.dates.map((date, i) => [date.slice(0, 7), i]));
  const countyLabelByFips = new Map(counties.map((county) => [county.fips, `${county.name}, ${county.state}`]));
  const countyFipsByLabel = new Map(counties.map((county) => [`${county.name}, ${county.state}`, county.fips]));
  const states = [...new Set(counties.map((county) => county.state).filter(Boolean))].sort();
  // Golden-angle hue spacing keeps the state colors deterministic and distinct.
  const stateColors = new Map(states.map((state, index) => [
    state,
    d3.hsl((index * 137.508) % 360, 0.66, index % 2 ? 0.44 : 0.52).formatHex(),
  ]));

  container.replaceChildren();

  const controls = document.createElement('div');
  controls.className = 'scatter-controls';
  const countyControl = document.createElement('div');
  countyControl.className = 'control scatter-county-control';
  const countyLabel = document.createElement('label');
  countyLabel.htmlFor = 'scatter-county';
  countyLabel.textContent = 'Find a county';
  const countyInput = document.createElement('input');
  countyInput.id = 'scatter-county';
  countyInput.type = 'search';
  countyInput.setAttribute('list', 'scatter-county-options');
  countyInput.placeholder = 'Type county name';
  const countyOptions = document.createElement('datalist');
  countyOptions.id = 'scatter-county-options';
  countyControl.append(countyLabel, countyInput, countyOptions);
  controls.appendChild(countyControl);

  const clearBrushButton = document.createElement('button');
  clearBrushButton.type = 'button';
  clearBrushButton.className = 'scatter-clear-brush';
  clearBrushButton.textContent = 'Clear map highlight';
  clearBrushButton.disabled = true;
  const brushModeButton = document.createElement('button');
  brushModeButton.type = 'button';
  brushModeButton.className = 'scatter-brush-mode';
  brushModeButton.textContent = 'Brush counties';
  brushModeButton.setAttribute('aria-pressed', 'false');
  controls.append(brushModeButton, clearBrushButton);
  container.appendChild(controls);

  const stateFilter = document.createElement('div');
  stateFilter.className = 'scatter-state-filter';
  const stateFilterLabel = document.createElement('p');
  stateFilterLabel.className = 'scatter-state-filter-label';
  stateFilterLabel.textContent = 'Filter by state · select a state to compare its counties';
  const stateLegend = document.createElement('div');
  stateLegend.className = 'scatter-state-legend';
  stateLegend.setAttribute('role', 'group');
  stateLegend.setAttribute('aria-label', 'Filter counties by state');
  const stateButtons = new Map();
  for (const state of states) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'scatter-state-button';
    button.dataset.state = state;
    button.setAttribute('aria-label', `Show ${state} counties`);
    button.setAttribute('aria-pressed', 'false');
    const swatch = document.createElement('span');
    swatch.className = 'scatter-state-swatch';
    swatch.setAttribute('aria-hidden', 'true');
    swatch.style.backgroundColor = stateColors.get(state);
    const abbreviation = document.createElement('span');
    abbreviation.textContent = state;
    button.append(swatch, abbreviation);
    stateLegend.appendChild(button);
    stateButtons.set(state, button);
  }
  stateFilter.append(stateFilterLabel, stateLegend);
  container.appendChild(stateFilter);

  const chartLayout = document.createElement('div');
  chartLayout.className = 'scatter-chart-layout';
  const svg = d3.select(chartLayout).append('svg')
    .attr('class', 'scatter-svg')
    .attr('viewBox', `0 0 ${W} ${H}`)
    .attr('role', 'img')
    .attr('aria-label', 'Rent versus buy scatter plot. Dot color indicates state; the dashed line marks equal rent and estimated mortgage principal and interest.');
  const clipId = `scatter-plot-clip-${++nextClipId}`;
  svg.append('defs')
    .append('clipPath')
    .attr('id', clipId)
    .append('rect')
    .attr('x', PLOT_X)
    .attr('y', PLOT_Y)
    .attr('width', PLOT_SIZE)
    .attr('height', PLOT_SIZE);
  const zoomLayer = svg.append('g').attr('class', 'scatter-zoom-layer');
  const plot = zoomLayer.append('g').attr('class', 'scatter-plot');
  const brushLayer = zoomLayer.append('g').attr('class', 'scatter-brush');

  const guide = document.createElement('aside');
  guide.className = 'scatter-guide';
  guide.setAttribute('aria-label', 'Scatter plot guide');
  const guideTitle = document.createElement('h3');
  guideTitle.textContent = 'How to read this';
  const guideNotes = document.createElement('ul');
  guideNotes.className = 'scatter-guide-notes';
  [
    'Dot color identifies the county’s state. The dashed line marks equal monthly rent and mortgage P&I.',
    'Above the line, estimated mortgage P&I is higher than rent; below it, P&I is lower.',
    'In the full view, dots are equal size. Filter to a state to size dot area by county median household income.',
    'Scroll or pinch to rescale both axes; drag to pan. Turn on Brush counties to highlight the map.',
  ].forEach((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    guideNotes.appendChild(item);
  });
  const sizeLegend = document.createElement('div');
  sizeLegend.className = 'scatter-size-legend';
  const stateSummary = document.createElement('div');
  stateSummary.className = 'scatter-state-summary';
  stateSummary.hidden = true;
  stateSummary.setAttribute('aria-live', 'polite');
  const resetZoomButton = document.createElement('button');
  resetZoomButton.type = 'button';
  resetZoomButton.className = 'scatter-reset-zoom';
  resetZoomButton.textContent = 'Reset full view';
  guide.append(guideTitle, guideNotes, sizeLegend, stateSummary, resetZoomButton);
  chartLayout.appendChild(guide);
  container.appendChild(chartLayout);

  const tooltip = document.createElement('div');
  tooltip.className = 'scatter-tooltip';
  tooltip.hidden = true;
  tooltip.setAttribute('role', 'tooltip');
  container.appendChild(tooltip);

  const caption = document.createElement('div');
  caption.className = 'scatter-caption';
  const description = document.createElement('p');
  description.textContent =
    'Each point compares a county’s Zillow Observed Rent Index with its estimated monthly mortgage principal and interest for the selected month.';
  const caveats = document.createElement('ul');
  [
    'Mortgage estimates use the selected rate and down payment. They include principal and interest only, not taxes, insurance, PMI, or HOA.',
    'Home values and rents are nominal dollars. County median household income is a 2020–2024 pooled estimate applied to every month.',
    'Only counties with both rent and home-value data are plotted; income estimates may be unavailable for some counties.',
  ].forEach((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    caveats.appendChild(item);
  });
  caption.append(description, caveats);
  container.appendChild(caption);

  let points = [];
  let baseX = null;
  let baseY = null;
  let x = null;
  let y = null;
  let gridGroup = null;
  let xAxisGroup = null;
  let yAxisGroup = null;
  let parityLine = null;
  let parityLabel = null;
  let pointLayer = null;
  let selectedLayer = null;
  let selectedState = null;
  let incomeArea = null;
  let zoomTransform = d3.zoomIdentity;
  let brushSyncing = false;
  let brushInProgress = false;
  let brushMode = false;

  function showTooltip(point, event) {
    const gap = point.payment - point.rent;
    const comparison = gap > 0
      ? `${currency(gap)} more than rent`
      : gap < 0
        ? `${currency(Math.abs(gap))} less than rent`
        : 'the same as rent';
    const incomeText = Number.isFinite(point.county.income)
      ? `Median household income: ${currency(point.county.income)}/yr`
      : 'Median household income: unavailable';
    tooltip.textContent =
      `${point.county.name}, ${point.county.state}\n` +
      `Monthly rent (${monthYear(point.date)}): ${currency(point.rent)}\n` +
      `Estimated mortgage P&I: ${currency(point.payment)}\n` +
      `Difference: ${comparison}\n${incomeText}`;
    tooltip.hidden = false;
    const box = container.getBoundingClientRect();
    let left = event.clientX - box.left + 14;
    let top = event.clientY - box.top + 14;
    if (left + tooltip.offsetWidth > box.width) left = event.clientX - box.left - tooltip.offsetWidth - 14;
    if (top + tooltip.offsetHeight > box.height) top = event.clientY - box.top - tooltip.offsetHeight - 14;
    tooltip.style.left = `${Math.max(0, left)}px`;
    tooltip.style.top = `${Math.max(0, top)}px`;
  }

  function hideTooltip() {
    tooltip.hidden = true;
  }

  function isPointInFrame(point) {
    const radius = radiusForIncome(point.county.income);
    const px = x(point.rent);
    const py = y(point.payment);
    return px - radius >= PLOT_X && px + radius <= PLOT_RIGHT &&
      py - radius >= PLOT_Y && py + radius <= PLOT_BOTTOM;
  }

  function nearestPoint(px, py, maxDistance = Infinity) {
    if (!x || !y) return null;
    let closest = null;
    let distance = maxDistance;
    const rect = svg.node().getBoundingClientRect();
    const scaleX = rect.width / W;
    const scaleY = rect.height / H;
    for (const point of points) {
      const screenX = x(point.rent);
      const screenY = y(point.payment);
      if (!isPointInFrame(point)) continue;
      const nextDistance = Math.hypot((screenX - px) * scaleX, (screenY - py) * scaleY);
      if (nextDistance < distance) {
        closest = point;
        distance = nextDistance;
      }
    }
    return closest ? { point: closest, distance } : null;
  }

  function onPointerMove(event) {
    if (brushInProgress || event.buttons) {
      hideTooltip();
      return;
    }
    const [px, py] = d3.pointer(event, svg.node());
    const nearest = nearestPoint(px, py, 14);
    if (nearest) showTooltip(nearest.point, event);
    else hideTooltip();
  }

  function onPointClick(event) {
    if (event.shiftKey || event.defaultPrevented) return;
    const [px, py] = d3.pointer(event, svg.node());
    const nearest = nearestPoint(px, py, 14);
    if (nearest) {
      const fips = nearest.point.county.fips;
      store.set({ selected: store.get().selected === fips ? null : fips });
    }
  }

  function onBrushEnd(event) {
    brushInProgress = false;
    if (brushSyncing || !event.sourceEvent) return;
    if (event.selection) {
      const [[x0, y0], [x1, y1]] = event.selection;
      const brushed = new Set(points
        .filter((point) => x(point.rent) >= x0 && x(point.rent) <= x1 &&
          y(point.payment) >= y0 && y(point.payment) <= y1)
        .map((point) => point.county.fips));
      store.set({ brushed: brushed.size ? brushed : null });
    } else if (store.get().brushed) {
      store.set({ brushed: null });
    }
  }

  const brush = d3.brush()
    .extent([[PLOT_X, PLOT_Y], [PLOT_RIGHT, PLOT_BOTTOM]])
    .filter((event) => (brushMode || event.shiftKey) && !event.button)
    .on('start', () => { brushInProgress = true; hideTooltip(); })
    .on('end', onBrushEnd);
  brushLayer.call(brush);

  const zoom = d3.zoom()
    .extent([[0, 0], [W, H]])
    .scaleExtent([1, 24])
    .translateExtent([[PLOT_X, PLOT_Y], [PLOT_RIGHT, PLOT_BOTTOM]])
    .filter((event) => event.type === 'wheel' || event.type === 'dblclick' ||
      (event.type === 'mousedown' && !brushMode && !event.shiftKey && event.button === 0) ||
      event.type === 'touchstart')
    .clickDistance(3)
    .on('zoom', (event) => {
      zoomTransform = event.transform;
      if (baseX && baseY) updateZoomedPlot();
      hideTooltip();
    });
  svg.call(zoom);

  function updateZoomedPlot() {
    x = zoomTransform.rescaleX(baseX);
    y = zoomTransform.rescaleY(baseY);
    gridGroup.call(d3.axisLeft(y).ticks(6).tickSize(-PLOT_SIZE).tickFormat(''));
    xAxisGroup.call(d3.axisBottom(x).ticks(6).tickFormat(compactCurrency).tickSizeOuter(0));
    yAxisGroup.call(d3.axisLeft(y).ticks(6).tickFormat(compactCurrency));
    pointLayer.selectAll('.scatter-point')
      .attr('cx', (point) => x(point.rent))
      .attr('cy', (point) => y(point.payment))
      .attr('display', (point) => isPointInFrame(point) ? null : 'none');

    const domainMin = Math.max(0, x.domain()[0], y.domain()[0]);
    const domainMax = Math.min(x.domain()[1], y.domain()[1]);
    const hasParity = domainMax >= domainMin;
    parityLine.attr('display', hasParity ? null : 'none');
    parityLabel.attr('display', hasParity ? null : 'none');
    if (hasParity) {
      const labelValue = domainMin + (domainMax - domainMin) * 0.76;
      parityLine
        .attr('x1', x(domainMin)).attr('y1', y(domainMin))
        .attr('x2', x(domainMax)).attr('y2', y(domainMax));
      parityLabel
        .attr('x', x(labelValue))
        .attr('y', y(labelValue) - 8);
    }

    applyEmphasis();
    syncBrush();
  }

  function syncBrush() {
    if (!pointLayer || brushSyncing) return;
    const brushed = store.get().brushed;
    if (!brushed || brushed.size === 0) {
      brushSyncing = true;
      brushLayer.call(brush.move, null);
      brushSyncing = false;
      return;
    }

    const selectedPoints = points.filter((point) =>
      brushed.has(point.county.fips) && isPointInFrame(point));
    if (selectedPoints.length === 0) {
      brushSyncing = true;
      brushLayer.call(brush.move, null);
      brushSyncing = false;
      return;
    }
    const px = selectedPoints.map((point) => x(point.rent));
    const py = selectedPoints.map((point) => y(point.payment));
    const pad = 5;
    const bounds = [
      [Math.max(PLOT_X, d3.min(px) - pad), Math.max(PLOT_Y, d3.min(py) - pad)],
      [Math.min(PLOT_RIGHT, d3.max(px) + pad), Math.min(PLOT_BOTTOM, d3.max(py) + pad)],
    ];
    brushSyncing = true;
    brushLayer.call(brush.move, bounds);
    brushSyncing = false;
  }

  function radiusForIncome(income) {
    if (!incomeArea || !Number.isFinite(income)) return 3.5;
    return Math.sqrt(incomeArea(income) / Math.PI);
  }

  function updateStateLegend() {
    for (const [state, button] of stateButtons) {
      const isSelected = state === selectedState;
      button.classList.toggle('is-selected', isSelected);
      button.classList.toggle('is-dimmed', selectedState !== null && !isSelected);
      button.setAttribute('aria-pressed', String(isSelected));
    }
  }

  function updateCountyOptions() {
    countyOptions.replaceChildren();
    for (const county of counties) {
      if (selectedState && county.state !== selectedState) continue;
      const option = document.createElement('option');
      option.value = countyLabelByFips.get(county.fips);
      countyOptions.appendChild(option);
    }
  }

  function syncCountyInput() {
    countyInput.value = countyLabelByFips.get(store.get().selected) ?? '';
  }

  function appendSummaryRow(list, label, value) {
    const term = document.createElement('dt');
    term.textContent = label;
    const definition = document.createElement('dd');
    definition.textContent = value;
    list.append(term, definition);
  }

  function updateStateSummary(date, rate, downPct) {
    stateSummary.replaceChildren();
    if (!selectedState) {
      stateSummary.hidden = true;
      return;
    }

    stateSummary.hidden = false;
    const title = document.createElement('h4');
    title.textContent = `${selectedState} · ${monthYear(date)}`;
    const details = document.createElement('dl');
    const incomes = points.map((point) => point.county.income).filter(Number.isFinite);
    appendSummaryRow(details, 'Counties plotted', `${points.length.toLocaleString()} of ${counties.filter((county) => county.state === selectedState).length}`);
    appendSummaryRow(details, 'Median county income', incomes.length ? `${currency(median(incomes))}/yr` : 'Unavailable');
    appendSummaryRow(details, 'Median monthly rent', points.length ? `${currency(median(points.map((point) => point.rent)))}/mo` : 'Unavailable');
    appendSummaryRow(details, 'Median mortgage P&I', points.length ? `${currency(median(points.map((point) => point.payment)))}/mo` : 'Unavailable');
    const settings = document.createElement('p');
    settings.textContent = `${Number(rate).toFixed(2)}% rate · ${Math.round(downPct * 100)}% down`;
    stateSummary.append(title, details, settings);
  }

  function updateSizeLegend() {
    sizeLegend.replaceChildren();
    const title = document.createElement('h4');
    title.textContent = selectedState ? 'Dot area · median income' : 'Dot size';
    const description = document.createElement('p');
    if (!selectedState) {
      description.textContent = 'All counties are the same size in the full view. Choose a state above to compare county income.';
      sizeLegend.append(title, description);
      return;
    }

    const incomePoints = points.filter((point) => Number.isFinite(point.county.income));
    if (!incomePoints.length) {
      description.textContent = 'No county income estimates are available for this state and month.';
      sizeLegend.append(title, description);
      return;
    }

    description.textContent = 'Circle area is proportional to 2020–2024 median household income.';
    sizeLegend.append(title, description);
    const values = incomePoints.map((point) => point.county.income);
    const examples = [d3.min(values), median(values), d3.max(values)]
      .filter((value, index, list) => list.indexOf(value) === index);
    const examplesList = document.createElement('div');
    examplesList.className = 'scatter-size-examples';
    for (const income of examples) {
      const row = document.createElement('div');
      row.className = 'scatter-size-example';
      const circle = document.createElement('span');
      circle.className = 'scatter-size-circle';
      const diameter = radiusForIncome(income) * 2;
      circle.style.width = `${diameter}px`;
      circle.style.height = `${diameter}px`;
      circle.style.backgroundColor = stateColors.get(selectedState);
      const label = document.createElement('span');
      label.textContent = currency(income);
      row.append(circle, label);
      examplesList.appendChild(row);
    }
    const missing = points.some((point) => !Number.isFinite(point.county.income));
    if (missing) {
      const row = document.createElement('div');
      row.className = 'scatter-size-example';
      const circle = document.createElement('span');
      circle.className = 'scatter-size-circle is-missing';
      circle.style.borderColor = stateColors.get(selectedState);
      circle.style.backgroundColor = stateColors.get(selectedState);
      const label = document.createElement('span');
      label.textContent = 'Income unavailable';
      row.append(circle, label);
      examplesList.appendChild(row);
    }
    sizeLegend.appendChild(examplesList);
  }

  function applyEmphasis() {
    if (!pointLayer) return;
    const { selected, brushed } = store.get();
    pointLayer.selectAll('.scatter-point')
      .attr('class', (point) => `scatter-point${point.county.fips === selected ? ' is-selected' : ''}` +
        (selectedState && !Number.isFinite(point.county.income) ? ' income-missing' : ''))
      .style('opacity', (point) => brushed && !brushed.has(point.county.fips) ? 0.18 : null);
    selectedLayer.selectAll('*').remove();
    const point = points.find((item) => item.county.fips === selected && isPointInFrame(item));
    if (point) {
      selectedLayer.append('circle')
        .attr('class', 'scatter-selected-ring')
        .attr('cx', x(point.rent))
        .attr('cy', y(point.payment))
        .attr('r', radiusForIncome(point.county.income) + 4);
      selectedLayer.append('text')
        .attr('class', 'scatter-selected-label')
        .attr('x', x(point.rent) > PLOT_X + PLOT_SIZE * 0.72 ? x(point.rent) - 10 : x(point.rent) + 10)
        .attr('y', y(point.payment) - 10)
        .attr('text-anchor', x(point.rent) > PLOT_X + PLOT_SIZE * 0.72 ? 'end' : 'start')
        .text(`${point.county.name}, ${point.county.state}`);
    }
    clearBrushButton.disabled = !brushed || brushed.size === 0;
  }

  function renderEmpty(message) {
    points = [];
    baseX = null;
    baseY = null;
    x = null;
    y = null;
    plot.selectAll('*').remove();
    plot.append('text')
      .attr('class', 'scatter-empty')
      .attr('x', PLOT_X + PLOT_SIZE / 2)
      .attr('y', PLOT_Y + PLOT_SIZE / 2)
      .attr('text-anchor', 'middle')
      .text(message);
    svg.attr('aria-label', message);
    hideTooltip();
    pointLayer = null;
    selectedLayer = null;
    incomeArea = null;
    updateStateSummary(store.get().date, store.get().rate, store.get().downPct);
    updateSizeLegend();
  }

  function render() {
    const started = performance.now();
    const { date, rate, downPct } = store.get();
    const month = String(date).slice(0, 7);
    const priceColumn = zhviColumnByMonth.get(month);
    const rentColumn = zoriColumnByMonth.get(month);
    if (priceColumn === undefined || rentColumn === undefined) {
      renderEmpty(`Rent or home-value data is not available for ${monthYear(date)}.`);
      container.dataset.lastRenderMs = (performance.now() - started).toFixed(2);
      return;
    }

    const allPoints = [];
    for (const county of counties) {
      const priceRow = zhviRowByFips.get(county.fips);
      const rentRow = zoriRowByFips.get(county.fips);
      if (priceRow === undefined || rentRow === undefined) continue;
      const price = zhvi.values[priceRow][priceColumn];
      const rent = zori.values[rentRow][rentColumn];
      if (!Number.isFinite(price) || !Number.isFinite(rent)) continue;
      const payment = monthlyPayment(price, rate, downPct);
      if (!Number.isFinite(payment)) continue;
      allPoints.push({ county, date, rent, payment });
    }
    points = selectedState
      ? allPoints.filter((point) => point.county.state === selectedState)
      : allPoints;

    if (points.length === 0) {
      renderEmpty(selectedState
        ? `No counties in ${selectedState} have both rent and home-value data for ${monthYear(date)}.`
        : `No counties have both rent and home-value data for ${monthYear(date)}.`);
      container.dataset.lastRenderMs = (performance.now() - started).toFixed(2);
      return;
    }

    const maxValue = d3.max(points, (point) => Math.max(point.rent, point.payment));
    const axisMax = Math.max(1000, maxValue * 1.08);
    baseX = d3.scaleLinear().domain([0, axisMax]).nice().range([PLOT_X, PLOT_RIGHT]);
    baseY = d3.scaleLinear().domain(baseX.domain()).range([PLOT_BOTTOM, PLOT_Y]);
    x = zoomTransform.rescaleX(baseX);
    y = zoomTransform.rescaleY(baseY);
    const incomes = points.map((point) => point.county.income).filter(Number.isFinite);
    incomeArea = selectedState && incomes.length
      ? d3.scaleLinear()
        .domain([0, d3.max(incomes)])
        .range([0, Math.PI * 15 ** 2])
        .clamp(true)
      : null;

    plot.selectAll('*').remove();
    gridGroup = plot.append('g')
      .attr('class', 'scatter-grid')
      .attr('transform', `translate(${PLOT_X},0)`)
      .call(d3.axisLeft(y).ticks(6).tickSize(-PLOT_SIZE).tickFormat(''));
    yAxisGroup = plot.append('g')
      .attr('class', 'scatter-y-axis')
      .attr('transform', `translate(${PLOT_X},0)`)
      .call(d3.axisLeft(y).ticks(6).tickFormat(compactCurrency));
    xAxisGroup = plot.append('g')
      .attr('class', 'scatter-x-axis')
      .attr('transform', `translate(0,${PLOT_BOTTOM})`)
      .call(d3.axisBottom(x).ticks(6).tickFormat(compactCurrency).tickSizeOuter(0));
    plot.append('text')
      .attr('class', 'scatter-axis-label')
      .attr('x', PLOT_X + PLOT_SIZE / 2)
      .attr('y', PLOT_BOTTOM + 48)
      .attr('text-anchor', 'middle')
      .text('Monthly rent');
    plot.append('text')
      .attr('class', 'scatter-axis-label')
      .attr('transform', `translate(22,${PLOT_Y + PLOT_SIZE / 2}) rotate(-90)`)
      .attr('text-anchor', 'middle')
      .text('Estimated monthly mortgage P&I');
    parityLine = plot.append('line').attr('class', 'scatter-parity-line');
    parityLabel = plot.append('text')
      .attr('class', 'scatter-parity-label')
      .attr('text-anchor', 'end')
      .text('Rent = mortgage P&I');
    const domainMin = Math.max(0, x.domain()[0], y.domain()[0]);
    const domainMax = Math.min(x.domain()[1], y.domain()[1]);
    if (domainMax >= domainMin) {
      const labelValue = domainMin + (domainMax - domainMin) * 0.76;
      parityLine
        .attr('x1', x(domainMin)).attr('y1', y(domainMin))
        .attr('x2', x(domainMax)).attr('y2', y(domainMax));
      parityLabel
        .attr('x', x(labelValue))
        .attr('y', y(labelValue) - 8);
    } else {
      parityLine.attr('display', 'none');
      parityLabel.attr('display', 'none');
    }

    pointLayer = plot.append('g')
      .attr('class', 'scatter-points')
      .attr('clip-path', `url(#${clipId})`);
    pointLayer.selectAll('.scatter-point')
      .data(points, (point) => point.county.fips)
      .join('circle')
      .attr('class', (point) => `scatter-point${selectedState && !Number.isFinite(point.county.income) ? ' income-missing' : ''}`)
      .attr('cx', (point) => x(point.rent))
      .attr('cy', (point) => y(point.payment))
      .attr('display', (point) => isPointInFrame(point) ? null : 'none')
      .attr('r', (point) => radiusForIncome(point.county.income))
      .attr('fill', (point) => stateColors.get(point.county.state))
      .attr('stroke', (point) => selectedState && !Number.isFinite(point.county.income)
        ? 'var(--color-selected)'
        : 'var(--color-surface)')
      .append('title')
      .text((point) => `${point.county.name}, ${point.county.state}: rent ${currency(point.rent)}/mo; mortgage P&I ${currency(point.payment)}/mo; ` +
        (Number.isFinite(point.county.income) ? `median income ${currency(point.county.income)}/yr` : 'income unavailable'));
    selectedLayer = plot.append('g')
      .attr('class', 'scatter-selected')
      .attr('clip-path', `url(#${clipId})`);

    brushLayer.call(brush);
    syncBrush();
    applyEmphasis();
    updateStateSummary(date, rate, downPct);
    updateSizeLegend();
    svg.attr('aria-label',
      `Rent versus buy scatter plot for ${monthYear(date)}. ${points.length.toLocaleString()} counties plotted` +
      `${selectedState ? ` in ${selectedState}` : ''}. Dot color identifies state. ` +
      `${selectedState ? 'Dot area represents median household income.' : 'All dots are equal size.'} ` +
      'The horizontal axis is monthly rent and the vertical axis is estimated monthly principal and interest.');
    container.dataset.lastRenderMs = (performance.now() - started).toFixed(2);
  }

  function onCountyChange() {
    const fips = countyFipsByLabel.get(countyInput.value);
    if (fips) store.set({ selected: fips });
    else if (!countyInput.value) store.set({ selected: null });
    else syncCountyInput();
  }

  function onStateFilterClick(event) {
    const button = event.target.closest('button[data-state]');
    if (!button || !stateLegend.contains(button)) return;
    const nextState = button.dataset.state === selectedState ? null : button.dataset.state;
    selectedState = nextState;
    updateStateLegend();
    updateCountyOptions();
    if (store.get().brushed) store.set({ brushed: null });
    svg.call(zoom.transform, d3.zoomIdentity);
    render();
  }

  function toggleBrushMode() {
    brushMode = !brushMode;
    brushModeButton.setAttribute('aria-pressed', String(brushMode));
    brushModeButton.classList.toggle('is-active', brushMode);
    container.classList.toggle('is-brushing', brushMode);
  }

  function clearBrush() {
    store.set({ brushed: null });
  }

  function resetZoom() {
    selectedState = null;
    updateStateLegend();
    updateCountyOptions();
    brushMode = false;
    brushModeButton.setAttribute('aria-pressed', 'false');
    brushModeButton.classList.remove('is-active');
    container.classList.remove('is-brushing');
    if (store.get().brushed) store.set({ brushed: null });
    svg.call(zoom.transform, d3.zoomIdentity);
    render();
  }

  function onPointerLeave() {
    hideTooltip();
  }

  countyInput.addEventListener('change', onCountyChange);
  stateLegend.addEventListener('click', onStateFilterClick);
  brushModeButton.addEventListener('click', toggleBrushMode);
  clearBrushButton.addEventListener('click', clearBrush);
  resetZoomButton.addEventListener('click', resetZoom);
  svg.on('pointermove', onPointerMove)
    .on('pointerleave', onPointerLeave)
    .on('click', onPointClick);

  const offs = [
    store.on('date', render),
    store.on('rate', render),
    store.on('downPct', render),
    store.on('selected', () => { syncCountyInput(); applyEmphasis(); }),
    store.on('brushed', () => { syncBrush(); applyEmphasis(); }),
  ];

  updateCountyOptions();
  render();

  return {
    destroy() {
      offs.forEach((off) => off());
      countyInput.removeEventListener('change', onCountyChange);
      stateLegend.removeEventListener('click', onStateFilterClick);
      brushModeButton.removeEventListener('click', toggleBrushMode);
      clearBrushButton.removeEventListener('click', clearBrush);
      resetZoomButton.removeEventListener('click', resetZoom);
      svg.on('.zoom', null)
        .on('pointermove', null)
        .on('pointerleave', null)
        .on('click', null);
      brushLayer.selectAll('*').on('.brush', null);
      brush.on('start', null).on('end', null);
      container.classList.remove('is-brushing');
      container.replaceChildren();
    },
  };
}
