"""Generate fixed J2000 direction checks without aberration or refraction."""
import json
from pathlib import Path

import numpy as np
from skyfield.api import load
from skyfield.framelib import itrs
import spiceypy as sp

# Catalogue-independent ICRS directions. Galactic centre is the zero of
# Galactic coordinates rather than the radio position of Sagittarius A*.
stars = {
    'Polaris': (37.9545417, 89.2641111),
    'Sirius': (101.2871553, -16.7161159),
    'GalacticCentre': (266.404995, -28.936174),
}
sites = [('Earth', 37.5665, 126.978), ('Earth', -33.8688, 151.2093),
         ('Moon', 0, 0), ('Mars', -17.15344, 158.05771)]
sp.furnsh('reports/pck00011.tpc')
ts = load.timescale()
samples = []
for hour in (0, 6, 12, 18):
    # Match the app's UT1 convention, using Skyfield's own delta T.
    t = ts.ut1(2025, 1, 1, hour)
    for body, lat, lon in sites:
        if body == 'Earth':
            rotation = itrs.rotation_at(t)
        else:
            et = (t.tdb - 2451545.0) * 86400
            rotation = sp.pxform('J2000', 'IAU_'+body.upper(), et)
        for name, (ra, dec) in stars.items():
            v = sp.radrec(1., np.radians(ra), np.radians(dec))
            # Fixed axes to local north/east/up using SPICE Euler rotations.
            x, y, z = sp.rotate(np.radians(-lat), 2) @ sp.rotate(np.radians(lon), 3) @ rotation @ v
            altitude = np.degrees(np.arcsin(x))
            azimuth = np.degrees(np.arctan2(y, z)) % 360
            samples.append(dict(hour=hour,body=body,lat=lat,lon=lon,name=name,
                                altitude=round(altitude,7),azimuth=round(azimuth,7)))
Path('tests/fixtures/sky.json').write_text(json.dumps(samples, indent=2)+'\n')

# For the full date span isolate orientation error at a common physical
# epoch. Keep the app's UT1/TT mapping separate from Skyfield forecasts.
from subprocess import check_output

dates = [f'{year}-01-01T00:00:00Z' for year in range(1900,2101,10)]
dates += ['2100-12-31T23:59:59Z']
dates += [f'2026-{month:02}-01T00:00:00Z' for month in range(1,13)]
script = """const {AstroTime}=require('astronomy-engine')
console.log(JSON.stringify(JSON.parse(process.argv[1]).map(s=>{
  const t=new AstroTime(new Date(s)); return [t.ut,t.tt]
})))"""
times = json.loads(check_output(['node','-e',script,json.dumps(dates)]))
frames = []
for utc,(ut,tt) in zip(dates,times):
    entry = dict(utc=utc, Earth=itrs.rotation_at(ts.ut1_jd(2451545+ut)).tolist())
    for body in ('Moon','Mars'):
        entry[body] = sp.pxform('J2000','IAU_'+body.upper(),tt*86400).tolist()
    frames.append(entry)
Path('tests/fixtures/sky-epochs.json').write_text(json.dumps(frames,indent=1)+'\n')
