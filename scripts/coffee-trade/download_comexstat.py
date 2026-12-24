"""Download Brazil's monthly coffee exports by destination from Comex Stat.

Run: uv run python download_comexstat.py
Output:
  data/raw/comexstat/exports.json   latest published year and the year before

Comex Stat is the open API of Brazil's trade ministry (MDIC). No key needed.
"""
from __future__ import annotations
import json
import logging
import sys
import time
from pathlib import Path
import httpx

RAW_DIR = Path(__file__).parent / "data" / "raw" / "comexstat"
API = "https://api-comexstat.mdic.gov.br/general"
SUBHEADINGS = ("090111", "090112", "090121", "090122", "210111")

log = logging.getLogger("comexstat")


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    with httpx.Client(timeout=90) as client:
        r = client.get(f"{API}/dates/updated")
        r.raise_for_status()
        updated = r.json()["data"]
        year, month = int(updated["year"]), int(updated["monthNumber"])
        rows = []
        for y, last in ((year - 1, 12), (year, month)):
            time.sleep(3)  # the API throttles quick successive queries
            r = client.post(API, params={"language": "en"}, json={
                "flow": "export", "monthDetail": True,
                "period": {"from": f"{y}-01", "to": f"{y}-{last:02d}"},
                "filters": [{"filter": "subHeading", "values": list(SUBHEADINGS)}],
                "details": ["country", "subHeading"],
                "metrics": ["metricFOB", "metricKG"],
            })
            r.raise_for_status()
            got = r.json()["data"]["list"]
            if {int(x["monthNumber"]) for x in got} != set(range(1, last + 1)):
                log.error("%d: months missing from the response", y)
                return 1
            log.info("%d: %d rows, %d months", y, len(got), last)
            rows += got
    payload = {"year": year, "last_month": month, "rows": rows}
    (RAW_DIR / "exports.json").write_text(json.dumps(payload))
    return 0


if __name__ == "__main__":
    sys.exit(main())
