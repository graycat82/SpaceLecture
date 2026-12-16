"""Offline J2000 reference samples. Requires spiceypy and NASA DE440s + PCK11."""
import json
from pathlib import Path
import numpy as np
from skyfield.api import load
from skyfield.framelib import itrs

ts = load.timescale()
import spiceypy as spice

root = Path(__file__).resolve().parents[1]
for filename in ('de440s.bsp','pck00011.tpc'):
    spice.furnsh(str(root / 'reports' / filename))

# Find extrema independently from the application's orbital model.
samples = []
for index, name in enumerate('Mercury Venus Earth Mars Jupiter Saturn Uranus Neptune Pluto'.split(),1):
    code = 399 if index==3 else index
    def position(day):
        return spice.spkpos(str(code),day*86400,'J2000','NONE','10')[0]
    def distance(day):
        return np.linalg.norm(position(day))
    period = [88,225,366,687,4333,10760,30690,60200,90600][index-1]
    days = np.linspace(-min(period*.5,36523),min(period*.5,53500),1200)
    lengths = np.array([distance(t) for t in days])
    for kind,day in [('peri',days[lengths.argmin()]),('apo',days[lengths.argmax()]),
                     ('sample',9425.3128),('early',-36523.3),('late',36889.234)]:
        if kind in ('peri','apo'):
            for step in (days[1]-days[0],1,.1,.01):
                day=min([day+j*step/5 for j in range(-5,6)],key=lambda t:distance(t)*(1 if kind=='peri' else -1))
        mat=spice.pxform('IAU_'+name.upper(),'J2000',day*86400)
        # Compare Earth at matched UT1 rather than using the approximate PCK Earth pole.
        ut = None
        if name=='Earth':
            ut=float(day)
            mat=itrs.rotation_at(ts.ut1_jd(2451545+ut)).T
        earth=spice.spkpos('399',day*86400,'J2000','NONE','10')[0]
        samples.append(dict(name=name,kind=kind,tt=day,ut=ut,earth=earth.tolist(),position=position(day).tolist(),
                            pole=mat[:,2].tolist(),prime=mat[:,0].tolist()))
    print(name,days[lengths.argmin()],days[lengths.argmax()])
(root / 'tests/fixtures/planets.json').write_text(json.dumps(samples,indent=2)+'\n',encoding='utf8')
