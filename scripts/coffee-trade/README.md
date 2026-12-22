# Coffee trade — data pipeline

Downloads and transforms coffee data into the JSON files served by
`viz/coffee-trade/`. Output goes to `src/public/viz/coffee-trade/data/`.
Run manually. No API keys needed.

| Page section | Source | Scripts | Refresh |
|---|---|---|---|
| Flow map, Mexico, Panama | CEPII BACI (reconciled UN Comtrade) | `download_baci.py`, `transform.py` | Yearly, after the January release |
| Colombia chart | FNC workbooks | `download_fnc.py`, `transform_fnc.py` | Any month |
| 2026 so far, Colombia | FNC exports workbook | `download_fnc.py`, `transform_ytd.py` | Any month |
| 2026 so far, Brazil | Comex Stat (Brazilian customs) | `download_comexstat.py`, `transform_ytd.py` | Any month |
| Brazil chart | Cecafé monthly PDFs | `download_cecafe.py`, `transform_cecafe.py` | Any month |

`build_viz_data.py` turns all of the above into JSON and must run last.

## Run

    uv sync

    uv run python download_baci.py       # ~2 min, reads ~1 GB, stores ~5 MB
    uv run python transform.py

    uv run python download_fnc.py        # always fetches the latest workbooks
    uv run python transform_fnc.py

    uv run python download_cecafe.py     # skips PDFs already on disk
    uv run python transform_cecafe.py

    uv run python download_comexstat.py
    uv run python transform_ytd.py       # needs both FNC and Comex Stat

    uv run python build_viz_data.py

Each source is independent: to refresh only one, run its two scripts and then
`build_viz_data.py`, which needs the parquet files of all of them.

## New BACI release

Bump `VERSION` and `LAST_YEAR` in `download_baci.py`. Each version downloads to
its own folder, and all years are fetched again on purpose: CEPII revises
history, so versions must not be mixed. The latest year is always preliminary.

BACI values are FOB, in current USD. "Other Asia, n.e.s." is shown as Taiwan.
Licence: Etalab 2.0 — keep the CEPII/BACI credit on the page.

## After refreshing

- The figures in `viz/coffee-trade/index.html` are hand-written, in English and
  Spanish. Update them, and the year ranges in the titles.
- Check with `npm run dev`, then commit the JSON files.

## Why not the Comtrade API

The page used Comtrade's free `preview` endpoint until December 2026. It caps
responses at 500 rows without warning, and our downloader stored empty files
for Germany and Vietnam because it asked for their expired country codes first.
