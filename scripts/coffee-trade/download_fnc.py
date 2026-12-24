"""Download FNC monthly production and exports XLSX files.

Run: uv run python download_fnc.py
Output:
  data/raw/fnc/produccion.xlsx
  data/raw/fnc/exportaciones.xlsx

FNC republishes both workbooks monthly under new URLs, so we look the current
links up on its statistics page. Every run refreshes both files.
"""
from __future__ import annotations
import logging
import re
import sys
from pathlib import Path
import httpx

RAW_DIR = Path(__file__).parent / "data" / "raw" / "fnc"
PAGE = "https://federaciondecafeteros.org/wp/estadisticas-cafeteras/"
UA = "Mozilla/5.0 (compatible; charts-d3-etl/1.0)"

# Local name -> pattern for the workbook's filename. Production lives inside
# the combined "Precios, area y produccion de cafe" workbook.
SOURCES = {
    "produccion.xlsx": re.compile(r"/Precios-area-y-produccion-de-cafe[^/]*\.xlsx$", re.I),
    "exportaciones.xlsx": re.compile(r"/Exportaciones-[^/]*\.xlsx$", re.I),
}

log = logging.getLogger("fnc_download")


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    with httpx.Client(headers={"User-Agent": UA}, timeout=60, follow_redirects=True) as client:
        page = client.get(PAGE)
        page.raise_for_status()
        links = sorted(set(re.findall(r"https?://[^\"'\s]+\.xlsx", page.text)))
        for name, pattern in SOURCES.items():
            matches = [u for u in links if pattern.search(u)]
            if len(matches) != 1:
                log.error("Expected one link for %s on %s, found %s. All xlsx links: %s",
                          name, PAGE, matches, links)
                return 1
            r = client.get(matches[0])
            r.raise_for_status()
            if not r.content.startswith(b"PK"):
                log.error("%s is not an XLSX file", matches[0])
                return 1
            tmp = RAW_DIR / f"{name}.tmp"
            tmp.write_bytes(r.content)
            tmp.replace(RAW_DIR / name)
            log.info("%s <- %s (%d KB)", name, matches[0], len(r.content) // 1024)
    return 0


if __name__ == "__main__":
    sys.exit(main())
