"""Offline reference only. pip install skyfield==1.55 skyfield-data==7.0.0"""
import json
from pathlib import Path
import numpy as np
from skyfield.api import load, wgs84
import skyfield_data

ts = load.timescale()
eph = load(str(Path(skyfield_data.__file__).parent / 'data' / 'de421.bsp'))
events, eclipses = [], []
for lat, lon in [(37.5665,126.978), (0,0), (69.65,18.96)]:
    observer = eph['earth'] + wgs84.latlon(lat,lon,elevation_m=1.7)
    for month,day in [(3,20),(6,21),(9,22),(12,21)]:
        t = ts.utc(2024,month,day,0,np.arange(0,1441,2))
        at = observer.at(t)
        for target,r in [('sun',695700),('moon',1737.4)]:
            alt,az,dist = at.observe(eph[target]).apparent().altaz()
            y = alt.degrees + 34/60*np.exp(-.0017/8) + np.degrees(
                np.arcsin(r/dist.km)+np.arccos(6378.1366/6378.1383))
            roots = [[round(120*(i-y[i]/(y[i+1]-y[i])),2),bool(y[i+1]>0)]
                     for i in np.where(np.diff(y>0))[0]]
            events.append(dict(lat=lat,lon=lon,date=t[0].utc_strftime('%Y-%m-%d'),
                               target=target,roots=roots,curve=alt.degrees[::60].round(5).tolist()))

# Closest apparent centres, area fraction by integrating chords of the solar disc.
for lat,lon,h,m in [(30.59,-98.665,18,36),(31.72,-97.37,18,40),
                     (32.49,-98.022,18,40),(32.29,-98.022,18,40),
                     (40.71,-74.01,19,25),(37.9967,-111.17,16,30)]:
    t = ts.utc(*((2023,10,14) if h==16 else (2024,4,8)),h,m,np.arange(-480,481))
    at = (eph['earth'] + wgs84.latlon(lat,lon,elevation_m=1.7)).at(t)
    sun,moon = [at.observe(eph[k]).apparent() for k in ['sun','moon']]
    sep = sun.separation_from(moon).radians
    i = int(np.argmin(sep))
    assert 0 < i < len(sep)-1
    s = np.arcsin(695700/sun.distance().km)
    r = np.arcsin(1737.4/moon.distance().km)
    x = np.linspace(-s[i],s[i],20001)
    chord = np.sqrt(np.maximum(0,np.minimum(s[i]**2-x*x,r[i]**2-(x-sep[i])**2)))
    fraction = np.trapezoid(2*chord,x)/(np.pi*s[i]**2)
    contacts = np.where(np.diff(sep<abs(r-s)))[0]
    eclipses.append(dict(lat=lat,lon=lon,time=t[i].utc_iso(),fraction=round(float(fraction),6),
                         contacts=[t[j].utc_iso() for j in contacts]))
# Independent north-limit search at a fixed meridian. Use one-second time samples.
t = ts.utc(2024,4,8,18,40,np.arange(-120,121))
lo,hi = 32.29,32.49
for _ in range(16):
    lat = (lo+hi)/2
    at = (eph['earth'] + wgs84.latlon(lat,-98.022,elevation_m=1.7)).at(t)
    sun,moon = [at.observe(eph[k]).apparent() for k in ['sun','moon']]
    if np.any(sun.separation_from(moon).radians + np.arcsin(695700/sun.distance().km)
              <= np.arcsin(1737.4/moon.distance().km)):
        lo = lat
    else:
        hi = lat
north = (lo+hi)/2
print('North limit',north)

# Airless apparent topocentric Sun and Moon at Seoul. DE421 ends in 2053.
root = Path(__file__).resolve().parents[1]
eph = load(str(root / 'reports' / 'de440s.bsp'))
dates = [(year,1,1) for year in range(1900,2101,10)] + [(2100,12,31)]
dates += [(2026,month,1) for month in range(1,13)]
# Astronomy Engine treats the supplied civil timestamp as UT1. Before UTC
# existed, Skyfield's proleptic UTC can differ from UT1 by tens of seconds.
t = ts.ut1(*zip(*dates))
labels = [f'{y:04}-{m:02}-{d:02}T00:00:00Z' for y,m,d in dates]
at = (eph['earth'] + wgs84.latlon(37.5665,126.978,elevation_m=1.7)).at(t)
directions = []
for target in ['sun','moon']:
    alt,az,_ = at.observe(eph[target]).apparent().altaz()
    directions.extend([time,target,round(float(a),7),round(float(b),7)]
                      for time,a,b in zip(labels,alt.degrees,az.degrees))
# Retain Skyfield's own forecast, then compare the same future epochs with
# the Espenak-Meeus TT-UT1 convention used by the simulation (2050-2150).
forecast = []
for index,date in enumerate(dates):
    if date[0] < 2050:
        continue
    y = 2000 + (t[index].ut1-2451545-14)/365.24217
    dt = -20 + 32*((y-1820)/100)**2 - .5628*(2150-y)
    matched = load.timescale(delta_t=dt).ut1(*date)
    at = (eph['earth'] + wgs84.latlon(37.5665,126.978,elevation_m=1.7)).at(matched)
    for target in ['sun','moon']:
        alt,az,_ = at.observe(eph[target]).apparent().altaz()
        forecast.append([labels[index],target,round(alt.degrees,7),round(az.degrees,7)])
    print(date,round(t[index].delta_t,2),round(dt,2))
out = root / 'tests' / 'fixtures' / 'de421.json'
out.with_name('de440s.json').write_text(json.dumps(dict(directions=directions,forecast=forecast),indent=2)+'\n',encoding='utf8')
out.write_text(json.dumps(dict(events=events,eclipses=eclipses,north=north),indent=2)+'\n',encoding='utf8')
