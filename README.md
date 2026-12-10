# The 30% Line

CMSC 471 Assignment 3: an interactive explanatory visualization of U.S. housing affordability.

A mortgage payment depends on the price of the home, the interest rate, and the income of the household. The map colors every county by the monthly principal-and-interest payment on its typical home as a share of the county's median household income, with the 30% rule of thumb as the center of the color scale. A rate slider and a down-payment slider recolor the map live, so you can see how much of "unaffordable" is the rate.

**Live demo:** TODO(url): add the GitHub Pages URL once Pages is enabled.

**Status:** data pipeline, county map, timeline, price-vs-rate decomposition, rent-vs-buy scatter and the rate and down-payment sliders are done; the scroll story is still to build.

## Team

TODO: names and who did what.

## Run locally

The page loads its data with `fetch()`, which browsers block on `file://`, so serve the folder:

```
python3 -m http.server 8000
```

then open <http://localhost:8000/>. There is no build step. D3 v7.9.0 and topojson-client 3.1.0 load from the jsDelivr CDN with pinned versions and integrity hashes.

## Deploy

Static files only. On GitHub: Settings → Pages → Deploy from a branch → `main` / `/ (root)`. All URLs in the page and code are relative, so it also works from a project subpath (`https://<user>.github.io/<repo>/`). The processed data is committed because Pages has no build step.

## Data and credits

Home values and rents from Zillow Research, mortgage rates from Freddie Mac via FRED, income from the U.S. Census Bureau ACS 2024 5-year table B19013, county boundaries from us-atlas. Provenance, schemas, transformations and known quirks are in [data/README.md](data/README.md). Citations still marked TODO are listed there and in the page footer.

Caveat: dollars are nominal, income is a 2020–2024 pooled estimate, and payments are principal and interest only.

## Timeline visualization

The timeline pairs the monthly share of counties with home-value and income data whose estimated 30-year mortgage payment exceeds the selected income threshold with the monthly-average 30-year mortgage rate. The solid line is the county share; the dashed line in the lower panel is the mortgage rate. A horizontal rule marks the selected threshold. If a county is selected on the map, its payment-to-income burden is overlaid as a dotted line, with gaps where the underlying home-value, income or rate data is missing.

The blue vertical marker follows the current month selected in the map. Click or drag across either chart panel to move it; keyboard users can focus the chart and use the arrow keys, Page Up/Down, or Home/End. The Play button steps through the months, and the comparison-month marker is labeled but read-only in this view.

Interpret the trend with care: home values and payments are in nominal dollars; the 2020–2024 pooled median household income estimate is applied to every month; and payments include principal and interest only, not property taxes, insurance, PMI or HOA. The number of counties with enough data varies over time and is reported below the chart.

## Price and rate decomposition

The chart starts with a county that has data for both comparison months. Select any county on the map to switch the example, then use “Compare from” to choose the starting month. The map’s current month is the ending month. The payment bridge displays the two endpoint payments and a set of interactive, icon-led cards for the price effect, rate effect, and their interaction. The effect meters compare each contribution with the largest component and show its direction; select, hover over, or keyboard-focus a card to read its explanation. The current down-payment setting is held fixed across both months, and the mortgage rate for each month is the actual monthly average.

The price effect changes the home value while holding the starting rate fixed; the rate effect changes the rate while holding the starting home value fixed. The interaction is the additional effect from the changed rate applying to the changed price. Together these components sum to the total payment change, which can be positive or negative. Home values and payment amounts are nominal dollars; payments exclude taxes, insurance, PMI, and HOA.

## Rent versus buy scatter

Each point represents a county with both Zillow rent and home-value data for the selected month. The horizontal axis is monthly rent; the vertical axis is estimated monthly principal and interest for a 30-year mortgage using the current rate and down-payment controls. The dashed parity line marks equal monthly rent and mortgage P&I: counties above it have a higher estimated mortgage payment, and counties below it have a lower one.

Point color identifies its state. Choose a state from the abbreviation legend to filter the plot; within that state, point area represents county median household income. In the full view, all points have equal size. The sidebar reports the plotted state’s county count and median income, rent, and mortgage payment. Counties without an income estimate remain visible as small outlined points.

Hover for county details or search for a county by name to pin it across views. Scroll or pinch to zoom the axes and drag to pan. Turn on “Brush counties” before dragging to highlight counties on the map. “Reset full view” clears the state filter and zoom so every state is visible again; “Clear map highlight” clears a brush. Zillow rents and home values are nominal dollars; income is the 2020–2024 pooled estimate; the mortgage estimate excludes taxes, insurance, PMI, and HOA. Only counties with both monthly rent and home-value data appear.
