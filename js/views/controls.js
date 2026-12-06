// Controls view: mortgage-rate slider and down-payment slider.
//
// View contract (PLAN.md §4.6): init(container, data, store) -> { destroy() }
// Reads `rate` and `downPct` from the store (so other views can move them) and writes them back
// with store.set(). It touches no other view's DOM.
//
// Scope note: Part 1 only needs these two sliders. The search box, "your income" panel,
// threshold and date controls from PLAN.md §3 are still to do; add them in this file.

const pct = (x, digits = 0) => `${(x * 100).toFixed(digits)}%`;

function monthYear(isoDate) {
  const [y, m] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function init(container, data, store) {
  // Slider bounds come from the data: weekly rates over the span the ZHVI covers.
  const start = data.zhvi.dates[0];
  const { dates, rate } = data.rates.weekly;
  const inRange = dates.map((d, i) => i).filter((i) => dates[i] >= start);
  const lowIdx = inRange.reduce((a, b) => (rate[b] < rate[a] ? b : a));
  const highIdx = inRange.reduce((a, b) => (rate[b] > rate[a] ? b : a));
  const low = { rate: rate[lowIdx], date: dates[lowIdx] };
  const high = { rate: rate[highIdx], date: dates[highIdx] };
  const latest = { rate: rate[rate.length - 1], date: dates[dates.length - 1] };
  const min = Math.floor(low.rate * 2) / 2;
  const max = Math.ceil(high.rate);

  container.innerHTML = `
    <div class="controls-grid">
      <div class="control">
        <label for="ctl-rate">30-year mortgage rate <output id="ctl-rate-out" for="ctl-rate"></output></label>
        <input id="ctl-rate" type="range" min="${min}" max="${max}" step="0.01">
        <div class="presets">
          <button type="button" data-rate="${low.rate}">Record low: ${low.rate}%</button>
          <button type="button" data-rate="${latest.rate}">Latest: ${latest.rate}% (${monthYear(latest.date)})</button>
        </div>
        <p class="hint">Freddie Mac weekly average; ${low.rate}%&ndash;${high.rate}% since ${start.slice(0, 4)}.</p>
      </div>
      <div class="control">
        <label for="ctl-down">Down payment <output id="ctl-down-out" for="ctl-down"></output></label>
        <input id="ctl-down" type="range" min="0" max="0.5" step="0.01">
        <p class="hint">Share of the price paid up front; the rest is the loan.</p>
      </div>
    </div>`;

  const rateIn = container.querySelector('#ctl-rate');
  const rateOut = container.querySelector('#ctl-rate-out');
  const downIn = container.querySelector('#ctl-down');
  const downOut = container.querySelector('#ctl-down-out');

  function sync(state) {
    rateIn.value = state.rate;
    rateOut.textContent = `${Number(state.rate).toFixed(2)}%`;
    downIn.value = state.downPct;
    downOut.textContent = pct(state.downPct);
  }

  const onRate = () => store.set({ rate: Number(rateIn.value) });
  const onDown = () => store.set({ downPct: Number(downIn.value) });
  const onPreset = (e) => {
    const b = e.target.closest('button[data-rate]');
    if (b) store.set({ rate: Number(b.dataset.rate) });
  };
  rateIn.addEventListener('input', onRate);
  downIn.addEventListener('input', onDown);
  container.addEventListener('click', onPreset);

  sync(store.get());
  const offs = [store.on('rate', () => sync(store.get())), store.on('downPct', () => sync(store.get()))];

  return {
    destroy() {
      offs.forEach((off) => off());
      container.removeEventListener('click', onPreset);
      container.replaceChildren();
    },
  };
}
