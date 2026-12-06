# The 30% Line

CMSC 471 Assignment 3: an interactive explanatory visualization of U.S. housing affordability.

A mortgage payment depends on the price of the home, the interest rate, and the income of the household. The map colors every county by the monthly principal-and-interest payment on its typical home as a share of the county's median household income, with the 30% rule of thumb as the center of the color scale. A rate slider and a down-payment slider recolor the map live, so you can see how much of "unaffordable" is the rate.

**Live demo:** TODO(url): add the GitHub Pages URL once Pages is enabled.

**Status:** data pipeline, county map and the rate and down-payment sliders are done; the timeline, price-vs-rate decomposition, rent-vs-buy scatter and scroll story are still to build.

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
