# Data

Everything the site loads is in `data/processed/` (generated) and `data/geo/` (vendored). The untouched downloads are in `data/raw/`. Regenerate the processed files only with `scripts/build_data.py`, never by hand.

**Contract version: 1.0.** Changing a file format needs a heads-up to everyone who reads it (PLAN.md §5.2) and a version bump here. Numbers quoted below were produced by `scripts/validate_data.py`; the full, regenerated list is in `report/facts.md`.

## Provenance

| File | What it is | Source | Citation status |
|---|---|---|---|
| `raw/County_zhvi_uc_sfrcondo_tier_0.33_0.67_sm_sa_month.csv` | Zillow Home Value Index, all homes (single-family + condo), middle tier (33rd–67th percentile), smoothed, seasonally adjusted, monthly, by county | Zillow Research. Zillow is not named inside the file; this is inferred from the standard Zillow file-name convention | **TODO**: Zillow Research data page URL, download date, attribution wording |
| `raw/County_zori_uc_sfrcondomfr_sm_sa_month.csv` | Zillow Observed Rent Index, single-family + condo + multi-family, smoothed, seasonally adjusted, monthly, by county | Zillow Research (same caveat) | **TODO**: same as above |
| `raw/FRED_MORTGAGE30US.csv` | Weekly average 30-year fixed mortgage rate, percent | Freddie Mac Primary Mortgage Market Survey, via FRED (series `MORTGAGE30US`). Inferred from the series ID | **TODO**: FRED series URL, Freddie Mac attribution text, download date |
| `raw/acs_b19013_2024/` | ACS 5-year 2024, table B19013, median household income by county (`-Data.csv`, `-Column-Metadata.csv`, `-Table-Notes.txt`), original file names kept | U.S. Census Bureau | See below |
| `geo/counties-10m.json` | County, state and nation boundaries as TopoJSON, unprojected, 10 m simplification | [us-atlas](https://github.com/topojson/us-atlas) v3.0.1 (ISC license), downloaded from `cdn.jsdelivr.net/npm/us-atlas@3.0.1/counties-10m.json`. Derived by us-atlas from the U.S. Census Bureau 2017 cartographic boundary files | Credited in the page footer |
| `processed/*.json` | Derived by `scripts/build_data.py` | The four sources above | n/a |

**ACS citation** (verbatim from `Table-Notes.txt`):

> U.S. Census Bureau. "Median Household Income in the Past 12 Months (in 2024 Inflation-Adjusted Dollars)" American Community Survey, ACS 5-Year Estimates Detailed Tables, Table B19013, 2024, https://data.census.gov/table/ACSDT5Y2024.B19013?q=B19013: Accessed on January 29, 2026.

**TODO**: the bundle's folder was timestamped `2026-12-05T134006`, which disagrees with "Accessed on January 29, 2026" in the notes. Decide which date to cite.

## Raw schemas

**ZHVI** (3,107 rows × 329 columns, one row per county) and **ZORI** (1,400 × 151) share their identifier columns:

| Column | Type | Notes |
|---|---|---|
| `RegionID` | string | Zillow's ID |
| `SizeRank` | int | 0 = largest county (Los Angeles) |
| `RegionName` | string | e.g. "Los Angeles County"; not unique across states |
| `RegionType` | string | always `county` |
| `StateName`, `State` | string | both are the two-letter code; redundant |
| `Metro` | string | blank for counties outside metro areas (1,271 of 3,107 in ZHVI) |
| `StateCodeFIPS` | string | 2 digits, zero-padded, **read as string** |
| `MunicipalCodeFIPS` | string | 3 digits, zero-padded, **read as string** |
| date columns | float, USD | month-end dates. ZHVI: 320 columns, `2000-03-31` … `2026-10-31`. ZORI: 142 columns, `2015-01-31` … `2026-10-31`. Blank = no value |

**FRED** (2,905 rows × 2): `observation_date` (`YYYY-MM-DD`, weekly Thursdays, 1971-04-02 … 2026-11-25), `MORTGAGE30US` (percent). No blanks.

**ACS B19013** (3,222 data rows × 4 plus an empty fifth column): `GEO_ID` (`0500000US` + 5-digit county FIPS), `NAME` ("Autauga County, Alabama"), `B19013_001E` (median household income estimate, 2024 dollars), `B19013_001M` (90% margin of error; see the ACS notes for the exact definition). The second line of the file is a human-readable header row.

## Processed schemas (the contracts)

All files are compact JSON with no NaN and no zeros standing in for gaps: **a missing value is `null`**. Dollars are rounded to integers.

**`processed/counties.json`**: array of 3,107 objects (every ZHVI county), sorted by `sizeRank`, then FIPS.

| Field | Type | Notes |
|---|---|---|
| `fips` | string | 5 digits, zero-padded. The join key everywhere |
| `name` | string | "Los Angeles County" |
| `state` | string | two-letter code |
| `metro` | string \| null | null for blank Metro |
| `sizeRank` | int | |
| `income` | int \| null | ACS median household income. null for the 8 Connecticut counties (no ACS match) and De Baca County, NM (suppressed). 3,098 non-null |
| `incomeMoe` | int \| null | margin of error, null whenever `income` is null |
| `hasRent` | bool | true for the 1,400 counties in ZORI |

`hasIncome` is not a field because it is `income !== null`.

**`processed/zhvi.json`** and **`processed/zori.json`**:
```json
{ "dates": ["2000-03-31", "..."], "fips": ["06037", "..."], "values": [[210239, 211000, null, "..."], "..."] }
```
`values[i][j]` is the value for `fips[i]` at `dates[j]`. In `zhvi.json`, `fips` equals the order of `counties.json`. In `zori.json`, `fips` is the 1,400 counties with `hasRent`, in the same relative order, so **do not index `zori.values` with a `counties.json` position**; look the FIPS up (`js/data.js` does).

**`processed/rates.json`**:
```json
{ "monthly": { "dates": ["1971-04", "..."], "rate": [7.33] }, "weekly": { "dates": ["1971-04-02", "..."], "rate": [7.33] } }
```
Monthly dates are `YYYY-MM` (match a Zillow date by its first 7 characters). Monthly rate = mean of that month's weekly values, rounded to 3 decimals. The last month (2026-11) has only 4 weekly observations and is later than the last Zillow month.

Sizes (gzip -9): counties 79 KiB, zhvi 2.14 MiB, zori 162 KiB, rates 16 KiB; **2.39 MiB total** (target: under 3 MB).

## Transformations (`scripts/build_data.py`)

1. **ACS:** read with `utf-8-sig` (the file starts with a byte-order mark); skip the second header row; drop the empty trailing column; convert the suppression markers `-` and `**` to null (any other non-numeric value would raise an error); `fips = GEO_ID[-5:]`; drop Puerto Rico (state code `72`, 78 rows).
2. **ZHVI / ZORI:** build `fips = StateCodeFIPS + MunicipalCodeFIPS` from the zero-padded string columns; keep identifier and date columns.
3. **FRED:** keep the weekly series; aggregate to monthly means keyed `YYYY-MM`.
4. **Join:** left join of every ZHVI county to ACS on `fips`; `hasRent` = FIPS present in ZORI.
5. **Round** dollars to integers; use `null` for gaps.
6. **Write** compact JSON.

`scripts/validate_data.py` re-derives every processed value from the raw files and asserts the join counts, null patterns and rounding. It also prints the report statistics.

## Known quirks

- **Connecticut.** Zillow and the boundary file use the 8 historical counties (09001–09015). ACS 2024 reports 9 planning regions (09110–09190), which have no Zillow counterpart. So the 8 CT counties have prices (and rents) but **no income**, and the map shows them as "no data". Not fixable without a crosswalk.
- **Alaska.** The boundary file (2017) still has Valdez-Cordova (02261), which has no Zillow or ACS row. ACS 2024 has Chugach (02063) and Copper River (02066), which have no shape. Neither has a Zillow row, so this does not affect the map beyond more "no data". In total 46 shapes have no Zillow row (Alaska, Kalawao County HI, and small counties in NE, NV, NM, ND, SD and TX; the list is in `report/facts.md`). The map draws them as "no data".
- **ACS suppression.** De Baca County, NM (35011) has `-` for the estimate and `**` for the margin of error. It is the only suppressed estimate; it becomes `income: null`.
- **Join counts.** 3,099 ZHVI counties match ACS by FIPS; 3,098 of those have a usable income. 1,392 of 1,400 ZORI counties match ACS (the 8 unmatched are Connecticut). All ZORI counties are in ZHVI. PLAN.md said "3,098 matched, 9 unmatched"; the correct statement is 3,099 matched, 8 unmatched (all Connecticut), and 3,098 with usable income.
- **Missingness is heavy and back-loaded.** 28.6% of ZHVI cells and 51.3% of ZORI cells are null. The last ZHVI month has no missing values; only 715 counties have all 320 months. Always handle `null`.
- **Income is a pooled 2020–2024 estimate** in 2024 dollars, while ZHVI/ZORI are nominal dollars for the month shown. Dividing an old price by this income mixes eras; the page says so.
- **The ZHVI is not the median sale price.** It is a smoothed, seasonally adjusted index of the typical home value in the 33rd–67th percentile range.
- **Byte-order mark.** The ACS CSV begins with a UTF-8 BOM. Reading it with plain `utf-8` makes the first column name `﻿GEO_ID`.
- **Puerto Rico** appears in the ACS and the boundary file but not in Zillow. It is dropped from ACS; the map does not draw it (Albers USA does not project it).
- **FIPS as numbers** silently breaks joins ("06" becomes 6). Read them as strings.
