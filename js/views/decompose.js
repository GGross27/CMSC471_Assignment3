// County payment decomposition: monthly principal and interest change split into price and rate effects.
//
// View contract (PLAN.md §4.6): init(container, data, store) -> { destroy() }
// Reads: store.date, compareDate, selected, downPct.
// Writes: store.compareDate only.
// Uses the global `d3` loaded by index.html.

import { decompose, monthlyPayment } from '../finance.js';

const W = 960;
const H = 395;
const CARD_Y = 166;
const CARD_H = 205;

const monthYear = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const currency = (value) => new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
}).format(value);
const signedCurrency = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${currency(Math.abs(value))}`;

export function init(container, data, store) {
  const { dates, fips, values } = data.zhvi;
  const indexByMonth = new Map(dates.map((date, i) => [date.slice(0, 7), i]));
  const rowByFips = new Map(fips.map((fipsCode, i) => [fipsCode, i]));
  const countyByFips = new Map(data.counties.map((county) => [county.fips, county]));
  const rateByMonth = new Map(data.rates.monthly.dates.map((date, i) => [date, data.rates.monthly.rate[i]]));

  container.replaceChildren();

  const controls = document.createElement('div');
  controls.className = 'decompose-controls';
  const control = document.createElement('div');
  control.className = 'control';
  const label = document.createElement('label');
  label.htmlFor = 'decompose-compare-date';
  label.textContent = 'Compare from';
  const dateInput = document.createElement('input');
  dateInput.id = 'decompose-compare-date';
  dateInput.type = 'month';
  dateInput.min = dates[0].slice(0, 7);
  dateInput.max = dates[dates.length - 1].slice(0, 7);
  control.append(label, dateInput);
  controls.appendChild(control);
  container.appendChild(controls);

  const svg = d3.select(container).append('svg')
    .attr('class', 'decompose-svg')
    .attr('viewBox', `0 0 ${W} ${H}`)
    .attr('role', 'group')
    .attr('aria-label', 'Payment change breakdown');
  const chart = svg.append('g').attr('class', 'decompose-chart');

  function syncDateInput() {
    dateInput.value = String(store.get().compareDate).slice(0, 7);
  }

  function renderEmpty(message) {
    svg.attr('aria-label', message);
    chart.selectAll('*').remove();
    chart.append('text')
      .attr('class', 'decompose-empty')
      .attr('x', W / 2)
      .attr('y', H / 2)
      .attr('text-anchor', 'middle')
      .text(message);
  }

  function render() {
    const started = performance.now();
    const { selected, compareDate, date, downPct } = store.get();
    const startIndex = indexByMonth.get(String(compareDate).slice(0, 7));
    const endIndex = indexByMonth.get(String(date).slice(0, 7));
    if (startIndex === undefined || endIndex === undefined) {
      renderEmpty('A comparison month is not available in the home-value data.');
      container.dataset.lastRenderMs = (performance.now() - started).toFixed(2);
      return;
    }

    const county = selected
      ? countyByFips.get(selected)
      : data.counties.find((item) => {
        const row = rowByFips.get(item.fips);
        return row !== undefined &&
          Number.isFinite(values[row][startIndex]) &&
          Number.isFinite(values[row][endIndex]);
      });
    const row = county ? rowByFips.get(county.fips) : undefined;
    if (!county || row === undefined) {
      renderEmpty(selected
        ? 'The selected county is not available in the home-value data.'
        : 'No county has home-value data for both comparison months.');
      container.dataset.lastRenderMs = (performance.now() - started).toFixed(2);
      return;
    }

    const startMonth = dates[startIndex].slice(0, 7);
    const endMonth = dates[endIndex].slice(0, 7);
    const priceA = values[row][startIndex];
    const priceB = values[row][endIndex];
    const rateA = rateByMonth.get(startMonth);
    const rateB = rateByMonth.get(endMonth);
    if (![priceA, priceB, rateA, rateB].every(Number.isFinite)) {
      const missing = [];
      if (!Number.isFinite(priceA)) missing.push(`home value for ${monthYear(dates[startIndex])}`);
      if (!Number.isFinite(rateA)) missing.push(`mortgage rate for ${monthYear(dates[startIndex])}`);
      if (!Number.isFinite(priceB)) missing.push(`home value for ${monthYear(dates[endIndex])}`);
      if (!Number.isFinite(rateB)) missing.push(`mortgage rate for ${monthYear(dates[endIndex])}`);
      renderEmpty(`Cannot show this comparison because it is missing ${missing.join(' and ')}.`);
      container.dataset.lastRenderMs = (performance.now() - started).toFixed(2);
      return;
    }

    const parts = decompose(priceA, priceB, rateA, rateB, downPct);
    const startPayment = monthlyPayment(priceA, rateA, downPct);
    const endPayment = monthlyPayment(priceB, rateB, downPct);
    const { priceEffect, rateEffect, interaction, total } = parts;

    svg.attr('aria-label',
      `Payment bridge for ${county.name}, ${county.state}: from ${currency(startPayment)} per month in ${monthYear(dates[startIndex])} ` +
      `to ${currency(endPayment)} per month in ${monthYear(dates[endIndex])}; total change ${signedCurrency(total)} per month.`);

    const components = [
      { kind: 'price', title: 'Home price', value: priceEffect, icon: 'house' },
      { kind: 'rate', title: 'Mortgage rate', value: rateEffect, icon: 'percent' },
      { kind: 'interaction', title: 'Price × rate', value: interaction, icon: 'combine' },
    ];

    chart.selectAll('*').remove();

    const startX = 28;
    const endpointW = 260;
    const endpointY = 28;
    const endpointH = 94;
    const endX = W - startX - endpointW;
    const centerX = W / 2;
    const centerW = 280;
    const centerX0 = centerX - centerW / 2;
    const direction = total > 0 ? '↑' : total < 0 ? '↓' : '↔';

    const endpoints = [
      { x: startX, label: `THEN · ${monthYear(dates[startIndex])}`, amount: startPayment, align: 'start' },
      { x: endX, label: `NOW · ${monthYear(dates[endIndex])}`, amount: endPayment, align: 'end' },
    ];
    const endpointGroups = chart.selectAll('.decompose-endpoint')
      .data(endpoints)
      .join('g')
      .attr('class', 'decompose-endpoint')
      .attr('transform', (item) => `translate(${item.x},${endpointY})`);
    endpointGroups.append('rect')
      .attr('class', 'decompose-endpoint-card')
      .attr('width', endpointW)
      .attr('height', endpointH)
      .attr('rx', 12);
    endpointGroups.append('text')
      .attr('class', 'decompose-endpoint-label')
      .attr('x', (item) => item.align === 'start' ? 20 : endpointW - 20)
      .attr('y', 30)
      .attr('text-anchor', (item) => item.align)
      .text((item) => item.label);
    endpointGroups.append('text')
      .attr('class', 'decompose-endpoint-value')
      .attr('x', (item) => item.align === 'start' ? 20 : endpointW - 20)
      .attr('y', 70)
      .attr('text-anchor', (item) => item.align)
      .text((item) => currency(item.amount));
    endpointGroups.append('text')
      .attr('class', 'decompose-endpoint-unit')
      .attr('x', (item) => item.align === 'start' ? 20 : endpointW - 20)
      .attr('y', 88)
      .attr('text-anchor', (item) => item.align)
      .text('/ month');

    chart.append('line')
      .attr('class', 'decompose-bridge-line')
      .attr('x1', startX + endpointW + 10)
      .attr('x2', centerX0 - 12)
      .attr('y1', endpointY + endpointH / 2)
      .attr('y2', endpointY + endpointH / 2);
    chart.append('line')
      .attr('class', 'decompose-bridge-line')
      .attr('x1', centerX0 + centerW + 12)
      .attr('x2', endX - 10)
      .attr('y1', endpointY + endpointH / 2)
      .attr('y2', endpointY + endpointH / 2);

    const net = chart.append('g')
      .attr('class', `decompose-net${total < 0 ? ' is-negative' : ''}`)
      .attr('transform', `translate(${centerX0},${endpointY + 10})`);
    net.append('rect')
      .attr('class', 'decompose-net-card')
      .attr('width', centerW)
      .attr('height', 74)
      .attr('rx', 14);
    net.append('text')
      .attr('class', 'decompose-net-label')
      .attr('x', centerW / 2)
      .attr('y', 25)
      .attr('text-anchor', 'middle')
      .text('TOTAL MONTHLY CHANGE');
    net.append('text')
      .attr('class', 'decompose-net-value')
      .attr('x', centerW / 2)
      .attr('y', 56)
      .attr('text-anchor', 'middle')
      .text(`${direction} ${currency(Math.abs(total))}`);

    const cardGap = 18;
    const cardW = (W - 2 * startX - 2 * cardGap) / 3;
    const maxComponent = Math.max(...components.map((component) => Math.abs(component.value)), 1);
    const cards = chart.selectAll('.decompose-component')
      .data(components)
      .join('g')
      .attr('class', (component) => `decompose-component decompose-component--${component.kind}`)
      .attr('data-kind', (component) => component.kind)
      .attr('aria-label', (component) => `${component.title}: ${signedCurrency(component.value)} per month`)
      .attr('transform', (_, i) => `translate(${startX + i * (cardW + cardGap)},${CARD_Y})`);
    cards.append('rect')
      .attr('class', 'decompose-component-bg')
      .attr('width', cardW)
      .attr('height', CARD_H)
      .attr('rx', 14);

    const iconX = 34, iconY = 34;
    cards.append('circle')
      .attr('class', 'decompose-icon-disc')
      .attr('cx', iconX)
      .attr('cy', iconY)
      .attr('r', 21);
    cards.filter((component) => component.icon === 'house').append('path')
      .attr('class', 'decompose-icon')
      .attr('d', `M ${iconX - 11} ${iconY} l 11 -10 l 11 10 M ${iconX - 7} ${iconY - 2} v 14 h 14 v -14 M ${iconX - 2} ${iconY + 12} v -7 h 4 v 7`);
    cards.filter((component) => component.icon === 'percent').append('text')
      .attr('class', 'decompose-icon-glyph')
      .attr('x', iconX)
      .attr('y', iconY + 7)
      .attr('text-anchor', 'middle')
      .text('%');
    cards.filter((component) => component.icon === 'combine').append('path')
      .attr('class', 'decompose-icon')
      .attr('d', `M ${iconX - 9} ${iconY - 5} h 18 M ${iconX + 4} ${iconY - 10} l 5 5 l -5 5 M ${iconX + 9} ${iconY + 5} h -18 M ${iconX - 4} ${iconY} l -5 5 l 5 5`);

    cards.append('text')
      .attr('class', 'decompose-component-title')
      .attr('x', 66)
      .attr('y', 39)
      .text((component) => component.title);
    cards.append('text')
      .attr('class', 'decompose-component-value')
      .attr('x', 22)
      .attr('y', 96)
      .text((component) => signedCurrency(component.value));
    cards.append('text')
      .attr('class', 'decompose-component-unit')
      .attr('x', 22)
      .attr('y', 119)
      .text('per month');

    const meterLeft = 22;
    const meterRight = cardW - 22;
    const meterCenter = cardW / 2;
    const meterHalf = (meterRight - meterLeft) / 2;
    cards.append('line')
      .attr('class', 'decompose-meter-track')
      .attr('x1', meterLeft)
      .attr('x2', meterRight)
      .attr('y1', 161)
      .attr('y2', 161);
    cards.append('line')
      .attr('class', 'decompose-meter-center')
      .attr('x1', meterCenter)
      .attr('x2', meterCenter)
      .attr('y1', 151)
      .attr('y2', 171);
    cards.append('line')
      .attr('class', 'decompose-meter-value')
      .attr('x1', (component) => component.value < 0
        ? meterCenter - meterHalf * Math.abs(component.value) / maxComponent
        : meterCenter)
      .attr('x2', (component) => component.value < 0
        ? meterCenter
        : meterCenter + meterHalf * Math.abs(component.value) / maxComponent)
      .attr('y1', 161)
      .attr('y2', 161);

    container.dataset.lastRenderMs = (performance.now() - started).toFixed(2);
  }

  function onCompareInput() {
    const date = dates.find((item) => item.slice(0, 7) === dateInput.value);
    if (date) store.set({ compareDate: date });
  }
  dateInput.addEventListener('change', onCompareInput);

  const offs = [
    store.on('date', render),
    store.on('compareDate', () => { syncDateInput(); render(); }),
    store.on('selected', render),
    store.on('downPct', render),
  ];

  syncDateInput();
  render();

  return {
    destroy() {
      offs.forEach((off) => off());
      dateInput.removeEventListener('change', onCompareInput);
      container.replaceChildren();
    },
  };
}