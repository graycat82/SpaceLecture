"""Offline CN+S references, J2000 km. Requires phase 4 and 6 local kernels."""
import json
import subprocess
from pathlib import Path
from functools import cache
import numpy as np
import spiceypy as sp
from skyfield.api import load
from satellite_kernels import cache as folder

sp.furnsh('reports/de440s.bsp')
sp.furnsh('reports/pck00011.tpc')
ts = load.timescale()

@cache
def chunks(k):
    for_files = []
    for path in sorted(folder.glob(f'{k}-*.bin')):
        a = np.memmap(path, dtype='<f8', mode='r')
        start, step, width = a[:3]
        for_files.append((start, step, a[3:].reshape(-1, int(width))))
    return for_files

def raw(k, t):
    for start, step, rows in chunks(k):
        i = int(np.floor((t - start) / step))
        if 0 <= i < len(rows):
            r = rows[i].copy()
            return np.array([sp.chbint(c, len(c)-1, r[:2], t)
                             for c in r[2:].reshape(3, -1)]).T
    raise ValueError((k,t))

# Use the same planet-system origin as the app for the satellite grid test.
def state(k,t):
    if k in (401,501,502,503,801):
        return state(k//100,t) + raw(k,t) - raw(k//100*100+99,t)
    result=sp.spkez(k,t,'J2000','NONE',0)[0].reshape(2,3)
    if k==9:
        # Same assumed centre displacement as the app, independently rotated by CSPICE.
        result[0]+=sp.pxform('IAU_PLUTO','J2000',t) @ [-2126,0,0]
    return result

def site(world, k, t, offset):
    def fixed(et):
        return sp.pxform('IAU_'+world.upper(),'J2000',et) @ offset
    pos,vel = state(k,t)
    return pos+fixed(t),vel+(fixed(t+.5)-fixed(t-.5))

def ray(k,t,observer):
    p,v=observer
    dt=0
    for _ in range(5):
        u=state(k,t-dt)[0]-p
        dt=np.linalg.norm(u)/sp.clight()
    return sp.stelab(u,v)

if __name__ == '__main__':
    # Match the numeric TT argument; the Skyfield TDB-TT difference is recorded separately.
    dates=[f'{y}-01-01' for y in range(1900,2101,10)]+[f'2026-{m:02}-01' for m in range(1,13)]
    dates += ['2100-12-31','2100-12-31T23:59:59.999','2024-04-08T18:40:01','2017-06-15T12:00:00',
              '2025-01-02T00:55:00','2025-01-01T04:29:43','2021-04-22T12:43:00','2025-01-03T08:13:27.345']
    dates=[(d if 'T' in d else d+'T00:00:00')+'Z' for d in dates]
    code="""const {AstroTime}=require('astronomy-engine')
    console.log(JSON.stringify(JSON.parse(process.argv[1]).map(d=>new AstroTime(new Date(d)).tt)))"""
    days=json.loads(subprocess.check_output(['node','-e',code,json.dumps(dates)]))
    samples=[]
    for utc,day in zip(dates,days):
        et=day*86400
        time=ts.tt_jd(2451545+day)
        sample=dict(utc=utc,tt=day,tdbMinusTT=float(time.tdb_fraction-time.tt_fraction)*86400, rays=[])
        for world,k,targets in [('Earth',399,[(10,'Sun'),(301,'Moon'),(1,'Mercury'),(2,'Venus'),(4,'Mars'),
                                (5,'Jupiter'),(6,'Saturn'),(7,'Uranus'),(8,'Neptune'),(9,'Pluto')]),
                                ('Moon',301,[(399,'Earth'),(10,'Sun')]),('Mars',4,[(10,'Sun'),(401,'Phobos')]),
                                ('Jupiter',5,[(501,'Io'),(10,'Sun')]),('Neptune',8,[(801,'Triton'),(10,'Sun')])]:
            for target,name in targets:
                u=ray(target,et,state(k,et))
                row=[world,name,u.round(5).tolist()]
                if target in (401,501,801):
                    radius={'Mars':3396.19,'Jupiter':71492,'Neptune':24764}[world]
                    eye=site(world,k,et,[radius+(.0017 if k==4 else 50),0,0])
                    row.append(ray(target,et,eye).round(5).tolist())
                sample['rays'].append(row)
        samples.append(sample)
        if utc.startswith('2025-01-02'):
            eye=site('Io',501,et,[1829.4017,0,0])
            a,b=ray(10,et,eye),ray(5,et,eye)
            s,r=np.arcsin([695700/np.linalg.norm(a),71492/np.linalg.norm(b)])
            d=sp.vsep(a,b)
            x=np.linspace(-s,s,200001)
            area=2*np.minimum(np.sqrt(np.maximum(0,s*s-x*x)),np.sqrt(np.maximum(0,r*r-(x-d)**2)))
            print('Io independent area',np.trapezoid(area,x)/(np.pi*s*s))
        if utc.startswith('2017'):
            phi,lam=np.radians([-30,-15.411])
            up=np.array([np.cos(phi)*np.cos(lam),np.cos(phi)*np.sin(lam),np.sin(phi)])
            axes=np.array([60268,60268,54364])
            offset=axes**2*up/np.linalg.norm(axes*up)+50*up
            eye=site('Saturn',6,et,offset)
            sun=sp.pxform('J2000','IAU_SATURN',et)@ray(10,et,eye)
            r=np.linalg.norm(offset-sun*offset[2]/sun[2])/60268
            tau=(1.35+.4*np.cos(21*r))*(.87+.09*np.sin(186*r)+.045*np.sin(436*r)+.035*np.cos(720*r))
            transmission=np.exp(-tau*np.linalg.norm(sun)/abs(sun[2]))
            incident=1361*(149597870.7/np.linalg.norm(state(10,et)[0]-eye[0]))**2*np.dot(up,sun)/np.linalg.norm(sun)
            print('Saturn independent',r,transmission,incident,incident*transmission)
    rows=[json.dumps(s,separators=(',',':')) for s in samples]
    Path('tests/fixtures/apparent.json').write_text('[\n'+',\n'.join(rows)+'\n]\n')

    # Estimate the affected interval without extrapolating between monthly samples.
    from skyfield.api import wgs84
    eph=load('reports/de440s.bsp')
    years,months=zip(*[(y,m) for y in range(2050,2101) for m in range(1,13)])
    t=ts.ut1(years,months,1)
    obs=eph['earth']+wgs84.latlon(37.5665,126.978,elevation_m=1.7)
    alt,az,_=obs.at(t).observe(eph['moon']).apparent().altaz()
    rows=[json.dumps([f'{y}-{m:02}-01',round(a,7),round(b,7)]) for y,m,a,b in zip(years,months,alt.degrees,az.degrees)]
    Path('tests/fixtures/forecast.json').write_text('[\n'+',\n'.join(rows)+'\n]\n')
