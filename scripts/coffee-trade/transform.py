"""Normalize raw BACI CSVs into parquet for build_viz_data.py.

Run: uv run python transform.py
Input:
  data/raw/baci/{VERSION}/{year}.csv      (t, i, j, k, v, q)
  data/raw/baci/{VERSION}/countries.csv
Output:
  data/processed/flows.parquet  (year, source, target, hs_code, value_usd, quantity_kg)
  data/processed/nodes.parquet  (year, iso3, exports_usd, imports_usd)

BACI quotes v in thousands of current USD (FOB) and q in metric tons. q is
missing for some small flows; we keep it NULL rather than 0.
"""
from __future__ import annotations
import logging
import sys
from pathlib import Path
import duckdb

from download_baci import FIRST_YEAR, LAST_YEAR, OUT as RAW

PROCESSED = Path(__file__).parent / "data" / "processed"

# UN trade statistics have no Taiwan entry; its trade is reported under
# "Other Asia, not elsewhere specified" (code 490), which BACI labels S19.
ISO3_OVERRIDES = {"S19": "TWN"}

log = logging.getLogger("transform")


def _sql_path(p: Path) -> str:
    return str(p).replace("'", "''")


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    PROCESSED.mkdir(parents=True, exist_ok=True)

    files = [RAW / f"{y}.csv" for y in range(FIRST_YEAR, LAST_YEAR + 1)]
    absent = [p.name for p in [*files, RAW / "countries.csv"] if not p.exists()]
    if absent:
        log.error("Missing in %s: %s. Run download_baci.py first.", RAW, ", ".join(absent))
        return 1

    con = duckdb.connect(":memory:")
    con.execute(f"""
        CREATE TABLE countries AS
        SELECT CAST(country_code AS INTEGER) AS code, country_iso3 AS iso3
        FROM read_csv('{_sql_path(RAW / "countries.csv")}', header=true, all_varchar=true)
    """)
    for baci_iso3, iso3 in ISO3_OVERRIDES.items():
        con.execute("UPDATE countries SET iso3 = ? WHERE iso3 = ?", [iso3, baci_iso3])

    file_list = ", ".join(f"'{_sql_path(p)}'" for p in files)
    con.execute(f"""
        CREATE TABLE raw AS
        SELECT CAST(t AS INTEGER)            AS year,
               CAST(i AS INTEGER)            AS exporter,
               CAST(j AS INTEGER)            AS importer,
               lpad(trim(k), 6, '0')         AS hs_code,
               CAST(trim(v) AS DOUBLE) * 1000     AS value_usd,
               TRY_CAST(trim(q) AS DOUBLE) * 1000 AS quantity_kg
        FROM read_csv([{file_list}], header=true, all_varchar=true)
    """)
    con.execute("""
        CREATE TABLE flows AS
        SELECT r.year, s.iso3 AS source, t.iso3 AS target, r.hs_code,
               SUM(r.value_usd) AS value_usd, SUM(r.quantity_kg) AS quantity_kg
        FROM raw r
        JOIN countries s ON r.exporter = s.code
        JOIN countries t ON r.importer = t.code
        WHERE s.iso3 <> t.iso3
        GROUP BY ALL
        ORDER BY ALL
    """)
    n_raw = con.execute("SELECT COUNT(*) FROM raw").fetchone()[0]
    n_flows = con.execute("SELECT COUNT(*) FROM flows").fetchone()[0]
    if n_raw != n_flows:
        log.warning("%d raw rows became %d flows (unknown country codes?)", n_raw, n_flows)

    con.execute("""
        CREATE TABLE nodes AS
        SELECT year, iso3, SUM(x) AS exports_usd, SUM(m) AS imports_usd
        FROM (
            SELECT year, source AS iso3, value_usd AS x, 0 AS m FROM flows
            UNION ALL
            SELECT year, target AS iso3, 0 AS x, value_usd AS m FROM flows
        )
        GROUP BY year, iso3
        ORDER BY year, iso3
    """)

    con.execute(f"COPY flows TO '{_sql_path(PROCESSED / 'flows.parquet')}' (FORMAT PARQUET);")
    con.execute(f"COPY nodes TO '{_sql_path(PROCESSED / 'nodes.parquet')}' (FORMAT PARQUET);")
    for year, n, usd in con.execute(
        "SELECT year, COUNT(*), SUM(value_usd) / 1e9 FROM flows GROUP BY year ORDER BY year"
    ).fetchall():
        log.info("%d: %d flows, $%.1fB", year, n, usd)
    log.info("Wrote flows.parquet (%d rows) and nodes.parquet", n_flows)
    return 0


if __name__ == "__main__":
    sys.exit(main())
