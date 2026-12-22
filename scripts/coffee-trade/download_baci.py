"""Download coffee trade flows from CEPII's BACI database (HS 2012 revision).

BACI is a reconciled version of UN Comtrade: one value per
(year, exporter, importer, product). Licence: Etalab 2.0 (cite CEPII/BACI).

The published zip is ~1.3 GB, covering every product. We read it through HTTP
range requests, pulling only the years we need (~100 MB each) and keeping only
the coffee rows, so nothing large is stored on disk.

Run: uv run python download_baci.py
Output:
  data/raw/baci/{VERSION}/{year}.csv      (skip-on-exists)
  data/raw/baci/{VERSION}/countries.csv
"""
from __future__ import annotations
import io
import logging
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import httpx

# BACI is released every January. To refresh, bump VERSION (YYYYMM) and
# LAST_YEAR. Never mix years from different versions: CEPII revises history.
VERSION = "202601"
FIRST_YEAR, LAST_YEAR = 2015, 2024
HS_REVISION = "HS12"  # oldest revision still covering all our years natively
HS_CODES = {"090111", "090112", "090121", "090122"}

URL = f"https://www.cepii.fr/DATA_DOWNLOAD/baci/data/BACI_{HS_REVISION}_V{VERSION}.zip"
OUT = Path(__file__).parent / "data" / "raw" / "baci" / VERSION
CHUNK = 8 << 20
WORKERS = 3  # be polite to CEPII's server

log = logging.getLogger("download_baci")


class HttpRangeFile(io.RawIOBase):
    """Minimal seekable read-only file backed by HTTP range requests."""

    def __init__(self, client: httpx.Client, url: str) -> None:
        self.client, self.url, self.pos = client, url, 0
        r = client.head(url)
        r.raise_for_status()
        self.size = int(r.headers["content-length"])

    def seekable(self) -> bool:
        return True

    def readable(self) -> bool:
        return True

    def tell(self) -> int:
        return self.pos

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        base = {io.SEEK_SET: 0, io.SEEK_CUR: self.pos, io.SEEK_END: self.size}[whence]
        self.pos = base + offset
        return self.pos

    def readinto(self, buf) -> int:
        if self.pos >= self.size:
            return 0
        end = min(self.pos + len(buf), self.size) - 1
        for attempt in range(4):
            try:
                r = self.client.get(self.url, headers={"Range": f"bytes={self.pos}-{end}"})
                if r.status_code == 206 and len(r.content) == end - self.pos + 1:
                    break
                log.warning("range request returned %d, retrying", r.status_code)
            except httpx.HTTPError as exc:
                log.warning("range request failed (%s), retrying", exc)
        else:
            raise OSError(f"could not read bytes {self.pos}-{end} of {self.url}")
        buf[: len(r.content)] = r.content
        self.pos += len(r.content)
        return len(r.content)


def write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


def fetch_year(year: int) -> None:
    dest = OUT / f"{year}.csv"
    if dest.exists():
        log.info("skip (exists): %s", dest.name)
        return
    with httpx.Client(timeout=90.0, follow_redirects=True) as client:
        z = zipfile.ZipFile(io.BufferedReader(HttpRangeFile(client, URL), CHUNK))
        rows = []
        with z.open(f"BACI_{HS_REVISION}_Y{year}_V{VERSION}.csv") as f:
            header = f.readline()
            if header.strip().split(b",") != [b"t", b"i", b"j", b"k", b"v", b"q"]:
                raise ValueError(f"unexpected BACI header: {header!r}")
            for line in f:
                # k may come without its leading zero (90111 = 090111)
                if line.split(b",", 4)[3].decode().strip('" ').zfill(6) in HS_CODES:
                    rows.append(line)
    if not rows:
        raise ValueError(f"no coffee rows found for {year}")
    write_atomic(dest, header + b"".join(rows))
    log.info("wrote %s (%d rows)", dest.name, len(rows))


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    OUT.mkdir(parents=True, exist_ok=True)

    countries = OUT / "countries.csv"
    if not countries.exists():
        with httpx.Client(timeout=90.0, follow_redirects=True) as client:
            z = zipfile.ZipFile(io.BufferedReader(HttpRangeFile(client, URL), CHUNK))
            write_atomic(countries, z.read(f"country_codes_V{VERSION}.csv"))

    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(fetch_year, range(FIRST_YEAR, LAST_YEAR + 1)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
