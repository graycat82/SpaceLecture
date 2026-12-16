"""Dense independent windows. Run after apparent_samples.py with the same local kernels."""
from datetime import datetime, timezone
import json
from pathlib import Path
import numpy as np
from skyfield.api import load, wgs84
from apparent_samples import sp, ts, site, ray, state

samples=json.loads(Path('tests/fixtures/apparent.json').read_text())

eph=load('reports/de440s.bsp')
results=[]
def record(date,kind,world,lat,lon,step,seconds,sep,r1,r2):
    # Linear interpolation at each sign change and a local quadratic vertex.
    gap=sep-r1-r2
    contacts=[]
    for i in np.flatnonzero(np.diff(gap<0)):
        contacts.append(seconds[i]-step*gap[i]/(gap[i+1]-gap[i]))
    if contacts:
        assert len(contacts)==2
        i=np.argmin(sep)
        l,m,r=sep[i-1:i+2]
        peak=seconds[i]+.5*step*(l-r)/(l+r-2*m)
        contacts.insert(1,peak)
    times=[round(float(t)*1000) for t in contacts]
    print(kind,date,lat,times,flush=True)
    results.append(dict(date=date,kind=kind,world=world,lat=lat,lon=lon,step=step,times=times))

# Use UT1 as civil labels and Skyfield's independent Delta T, without refraction.
for date,kind,lat,lon,target,radius in [
        *[('2024-04-08','solar',a,b,'moon',1737.4) for a,b in
          [(31.72,-97.37),(32.49,-98.022),(32.29,-98.022),(40.71,-74.01),(-40,120)]],
        ('2023-10-14','solar',37.9967,-111.17,'moon',1737.4),
        ('2019-11-11','Mercury',0,0,'mercury barycenter',2439.7),
        ('2012-06-05T12:00','Venus',0,0,'venus barycenter',6051.8),
        ('2022-11-08','lunar',0,0,'earth',6378.1366)]:
    start=datetime.fromisoformat(date).replace(tzinfo=timezone.utc)
    jd=start.timestamp()/86400+2440587.5
    step=10
    seconds=np.arange(0,86401,step)
    t=ts.ut1_jd(jd+seconds/86400)
    lunar=kind=='lunar'
    eye=eph['moon'] if lunar else eph['earth']+wgs84.latlon(lat,lon,elevation_m=1.7)
    p=eye.at(t)
    a,b=[p.observe(eph[k]).apparent() for k in ('sun',target)]
    sep=a.separation_from(b).radians
    ra=np.arcsin(695700/a.distance().km)
    rb=np.arcsin(radius/b.distance().km)
    if lunar:
        rb-=ra
        ra=np.arcsin(1737.4/b.distance().km)
    record(date,kind,'Earth',lat,lon,step,seconds,sep,ra,rb)

# Native satellite Chebyshev records and NAIF rotations. Use the common numeric TT.
for date,kind,world,lat,lon,hour,window,step,first,other,r1,r2 in [
    ('2025-01-01','solar','Mars',-17.15344,158.05771,4.5,180,.25,10,401,695700,13),
    ('2021-04-22','shadow','Jupiter',0,0,12.7,900,1,10,503,695700,2631.2),
    ('2025-01-01','mutual','Jupiter',0,0,18.5,1500,1,501,503,1829.4,2631.2)]:
    reference=next(s for s in samples if s['utc'].startswith(date))
    epoch=reference['tt']*86400-datetime.fromisoformat(reference['utc']).timestamp()%86400
    seconds=hour*3600+np.arange(-window,window+step,step)
    def discs(t):
        if world=='Mars':
            offset=sp.georec(np.radians(lon),np.radians(lat),.0017,3396.19,1-3376.2/3396.19)
            observer=site('Mars',4,t,offset)
        elif kind=='mutual':
            observer=site('Jupiter',5,t,[71542,0,0])
        else:
            observer=state(502,t)
        a,b=ray(first,t,observer),ray(other,t,observer)
        return sp.vsep(a,b),np.arcsin(r1/np.linalg.norm(a)),np.arcsin(r2/np.linalg.norm(b))
    record(date,kind,world,lat,lon,step,seconds,*np.array([discs(epoch+s) for s in seconds]).T)
Path('tests/fixtures/events.json').write_text(json.dumps(results,indent=2)+'\n')
