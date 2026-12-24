"""Exports by destination for the year in progress, for Colombia and Brazil.

Run: uv run python transform_ytd.py
Input:
  data/raw/fnc/exportaciones.xlsx     sheet 7: destination x type, monthly
  data/raw/comexstat/exports.json     Brazil's customs, monthly
Output:
  data/processed/ytd.parquet

Schema: origin | year | last_month | dest | type | usd | bags
Both years cover January..last_month, so they compare like with like.
`bags` are 60 kg bags of green equivalent. FNC already reports them that way;
Brazil's product weight is converted with the ICO factors below.
`dest` is ISO3, or the source's own name when it is missing from the maps:
build_viz_data.py fails if such a destination is big enough to be drawn.
"""
from __future__ import annotations
import json
import logging
import sys
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).parent
RAW = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"

GREEN_EQUIVALENT = {"green": 1.0, "roasted": 1.19, "soluble": 2.6}
HS_TYPE = {"090111": "green", "090112": "green", "090121": "roasted",
           "090122": "roasted", "210111": "soluble"}
FNC_TYPE = {"Café Verde": "green", "Tostados": "roasted",
            "Soluble": "soluble", "Extractos": "soluble"}

# iso3: (FNC name, Comex Stat name)
NAMES = {
    "USA": ("EE.UU.", "United States"), "CAN": ("Canadá", "Canada"),
    "DEU": ("Alemania", "Germany"), "BEL": ("Bélgica", "Belgium"),
    "JPN": ("Japón", "Japan"), "KOR": ("Corea del Sur", "South Korea"),
    "CHN": ("China", "China"), "MEX": ("México", "Mexico"),
    "NLD": ("Países Bajos", "Netherlands"), "ESP": ("España", "Spain"),
    "GBR": ("Reino Unido", "United Kingdom"), "AUS": ("Australia", "Australia"),
    "FRA": ("Francia", "France"), "SAU": ("Arabia Saudí", "Saudi Arabia"),
    "ITA": ("Italia", "Italy"), "CHL": ("Chile", "Chile"),
    "ISR": ("Israel", "Israel"), "NOR": ("Noruega", "Norway"),
    "ECU": ("Ecuador", "Ecuador"), "FIN": ("Finlandia", "Finland"),
    "SWE": ("Suecia", "Sweden"), "MYS": ("Malasia", "Malaysia"),
    "TWN": ("Taiwan", "Taiwan"), "TUR": ("Turquía", "Turkey"),
    "VNM": ("Vietnam", "Vietnam"), "GRC": ("Grecia", "Greece"),
    "ARG": ("Argentina", "Argentina"), "ARE": ("E.A.U.", "United Arab Emirates"),
    "POL": ("Polonia", "Poland"), "RUS": ("Federación Rusa", "Russia"),
    "COL": ("Colombia", "Colombia"), "BRA": ("Brasil", "Brazil"),
    "SVN": ("Eslovenia", "Slovenia"), "IDN": ("Indonesia", "Indonesia"),
    "PER": ("Perú", "Peru"), "PAN": ("Panamá", "Panama"),
    "PHL": ("Filipinas", "Philippines"), "SGP": ("Singapur", "Singapore"),
    "UKR": ("Ucrania", "Ukraine"), "URY": ("Uruguay", "Uruguay"),
    "PRY": ("Paraguay", "Paraguay"), "BOL": ("Bolivia", "Bolivia"),
    "CRI": ("Costa Rica", "Costa Rica"), "CHE": ("Suiza", "Switzerland"),
    "ROU": ("Rumanía", "Romania"), "PRT": ("Portugal", "Portugal"),
    "LBN": ("Líbano", "Lebanon"), "JOR": ("Jordania", "Jordan"),
    "NZL": ("Nueva Zelanda", "New Zealand"), "EST": ("Estonia", "Estonia"),
    "LVA": ("Letonia", "Latvia"), "DNK": ("Dinamarca", "Denmark"),
    "IRL": ("Irlanda", "Ireland"), "ZAF": ("Sudáfrica", "South Africa"),
    "EGY": ("Egipto", "Egypt"), "HKG": ("Hong Kong", "Hong Kong"),
    "SLV": ("El Salvador", "El Salvador"), "PRI": ("Puerto Rico", "Puerto Rico"),
    "ABW": ("Aruba", "Aruba"), "CUW": ("Curaçao", "Curaçao"),
    "DOM": ("Rep.Dominicana", "Dominican Republic"), "THA": ("Tailandia", "Thailand"),
    "QAT": ("Qatar", "Qatar"), "KWT": ("Kuwait", "Kuwait"),
    "CUB": ("Cuba", "Cuba"), "GUY": ("Guyana", "Guyana"),
    "IND": ("India", "India"), "GTM": ("Guatemala", "Guatemala"),
}

log = logging.getLogger("ytd")


def load_colombia() -> pd.DataFrame:
    raw = pd.read_excel(RAW / "fnc" / "exportaciones.xlsx", header=None,
                        sheet_name="7. Destino_Tipo_Vol_Val")
    header = raw.index[(raw[2] == "Año") & (raw[3] == "Mes")]
    if len(header) != 1:
        raise ValueError("FNC sheet 7: header row not found, the layout changed")
    df = raw.loc[header[0] + 1:, [2, 3, 4, 5, 7, 8]].dropna(subset=[2, 3, 4])
    df.columns = ["year", "month", "dest", "type", "bags", "usd"]
    unknown = set(df["type"]) - set(FNC_TYPE)
    if unknown:
        raise ValueError(f"FNC sheet 7: unknown coffee types {unknown}")
    df["type"] = df["type"].map(FNC_TYPE)
    df["dest"] = df["dest"].str.strip().replace({v[0]: k for k, v in NAMES.items()})
    return df.assign(origin="COL")


def load_brazil() -> pd.DataFrame:
    payload = json.loads((RAW / "comexstat" / "exports.json").read_text())
    df = pd.DataFrame(payload["rows"])
    df["type"] = df["subHeadingCode"].map(HS_TYPE)
    df["bags"] = df["metricKG"].astype(float) * df["type"].map(GREEN_EQUIVALENT) / 60
    df = df.rename(columns={"monthNumber": "month", "country": "dest", "metricFOB": "usd"})
    df["dest"] = df["dest"].replace({v[1]: k for k, v in NAMES.items()})
    return df[["year", "month", "dest", "type", "bags", "usd"]].assign(origin="BRA")


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    out = []
    for df in (load_colombia(), load_brazil()):
        df = df.astype({"year": int, "month": int, "bags": float, "usd": float})
        year = df["year"].max()
        last = df.loc[df["year"] == year, "month"].max()
        df = df[(df["year"] >= year - 1) & (df["month"] <= last)]
        got = df.groupby("year")["month"].nunique().to_dict()
        if got != {year - 1: last, year: last}:
            log.error("%s: incomplete months %s", df["origin"].iloc[0], got)
            return 1
        out.append(df.groupby(["origin", "year", "dest", "type"], as_index=False)
                   [["usd", "bags"]].sum().assign(last_month=last))
        for y, g in df.groupby("year"):
            log.info("%s Jan-%02d %d: US$%.0fM, %.2fM bags", g["origin"].iloc[0],
                     last, y, g["usd"].sum() / 1e6, g["bags"].sum() / 1e6)
    pd.concat(out).to_parquet(PROCESSED / "ytd.parquet", index=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
