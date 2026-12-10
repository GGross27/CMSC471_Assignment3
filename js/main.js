// Boot: load data, create the store, mount every view into its fixed container (PLAN.md §4.5–4.6).
// This is the only file that imports every view. To add a view, import it and add one line to VIEWS.

import { loadAll, latestDate } from './data.js';
import { createStore, STATE_DEFAULTS } from './state.js';
import * as controls from './views/controls.js';
import * as map from './views/map.js';
import * as timeline from './views/timeline.js';
import * as decompose from './views/decompose.js';
import * as scatter from './views/scatter.js';

/** [container selector, view module]. Each module exports init(container, data, store) -> { destroy() }. */
const VIEWS = [
  ['#controls', controls],
  ['#map', map],
  ['#timeline', timeline],
  ['#decompose', decompose],
  ['#scatter', scatter],
];

async function main() {
  const data = await loadAll();
  const weekly = data.rates.weekly;
  const store = createStore({
    ...STATE_DEFAULTS,
    date: latestDate(),                       // newest ZHVI month
    rate: weekly.rate[weekly.rate.length - 1], // newest weekly Freddie Mac rate
  });

  const mounted = [];
  for (const [selector, view] of VIEWS) {
    const el = document.querySelector(selector);
    try {
      mounted.push(view.init(el, data, store));
    } catch (err) {
      console.error(`View ${selector} failed to start`, err);
      el.textContent = `This view failed to load: ${err.message}`;
    }
  }
  // Debugging aid: inspect or drive the app from the browser console.
  window.__app = { data, store, mounted };
}

main().catch((err) => {
  console.error(err);
  const hint = location.protocol === 'file:' ? ' Open the page through a web server (python3 -m http.server), not file://.' : '';
  document.querySelector('#map').innerHTML = `<p class="map-error">Could not load the data: ${err.message}.${hint}</p>`;
});
