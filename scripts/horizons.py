"""Offline reference generation only. JPL requires sequential requests."""
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

out = Path(__file__).resolve().parents[1] / "tests" / "fixtures"
out.mkdir(parents=True, exist_ok=True)
for name, target, center in [
    ("Sun", 10, 0), ("Earth", 399, 0), ("Moon", 301, 399),
    ("Neptune", 899, 0), ("Io", 501, 599), ("IoDense", 501, 599)
]:
    params = dict(COMMAND=target, CENTER=f"500@{center}", MAKE_EPHEM="YES",
                  EPHEM_TYPE="VECTORS", REF_PLANE="FRAME", REF_SYSTEM="ICRF",
                  VEC_CORR="NONE", OUT_UNITS="KM-S", VEC_TABLE=1, CSV_FORMAT="YES",
                  TIME_TYPE="TDB", TLIST="2415021.5,2451545.0,2460676.5,2488433.5")
    if name == "IoDense":
        del params["TLIST"]
        params.update(START_TIME="2025-01-01", STOP_TIME="2025-01-03", STEP_SIZE="30 m")
    query = urlencode({k: f"'{v}'" for k, v in params.items()})
    url = "https://ssd.jpl.nasa.gov/api/horizons.api?format=json&" + query
    with urlopen(url, timeout=45) as response:
        data = json.load(response)
    if "$$SOE" not in data.get("result", ""):
        raise ValueError(data.get("error", data))
    # Preserve the source header (ephemeris model, units, axes) and raw rows.
    raw = "Target body name:" + data["result"].split("Target body name:")[1].split("$$EOE")[0] + "$$EOE"
    raw = "\n".join(line.rstrip() for line in raw.splitlines())
    (out / f"{name}.txt").write_text(url + "\n" + raw + "\n", encoding="utf8")
    print(name, raw.split("$$SOE")[1][:120])
