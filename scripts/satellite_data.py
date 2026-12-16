"""Offline build. Run satellite_kernels.py first, with pck00011.tpc in reports/."""
from pathlib import Path
import json
from itertools import zip_longest
import numpy as np
import spiceypy as sp
from satellite_kernels import cache

rows = """401 Phobos 포보스 Mars 0.31891 64
402 Deimos 데이모스 Mars 1.2624 16
501 Io 이오 Jupiter 1.769 11
502 Europa 유로파 Jupiter 3.551 6
503 Ganymede 가니메데 Jupiter 7.155 3
504 Callisto 칼리스토 Jupiter 16.689 2
601 Mimas 미마스 Saturn 0.9424 22
602 Enceladus 엔셀라두스 Saturn 1.3702 15
603 Tethys 테티스 Saturn 1.888 11
604 Dione 디오네 Saturn 2.737 8
605 Rhea 레아 Saturn 4.518 5
606 Titan 타이탄 Saturn 15.945 2
608 Iapetus 이아페투스 Saturn 79.32 1
705 Miranda 미란다 Uranus 1.4135 14
701 Ariel 아리엘 Uranus 2.52 8
702 Umbriel 움브리엘 Uranus 4.144 5
703 Titania 티타니아 Uranus 8.706 3
704 Oberon 오베론 Uranus 13.463 2
801 Triton 트리톤 Neptune 5.877 4
802 Nereid 네레이드 Neptune 360.136 2
808 Proteus 프로테우스 Neptune 1.1223 18""".splitlines()
sp.furnsh(str(cache.parent/'pck00011.tpc'))

def values(k, name):
    try:
        return sp.gdpool(f'BODY{k}_{name}',0,200).tolist()
    except sp.utils.exceptions.NotFoundError:
        return []

models={}
for row in rows:
    code,id,label,parent,period,rate=row.split()
    k=int(code)
    ra,dec,w=[values(k,key) for key in ('POLE_RA','POLE_DEC','PM')]
    if k==802:  # Unknown pole and phase. Provisional spin about Neptune's pole.
        ra,dec,w=[299.36,0,0],[43.46,0,0],[0,360*24/11.594,0]
    assert ra and dec and w, id
    args=values(k//100,'NUT_PREC_ANGLES')
    m=int((values(k//100,'MAX_PHASE_DEGREE') or [1])[0])+1
    terms=[]
    for i,(a,b,c) in enumerate(zip_longest(*(values(k,'NUT_PREC_'+key) for key in ('RA','DEC','PM')),fillvalue=0)):
        if a or b or c:
            terms.append([a,b,c,*args[m*i:m*i+m]])
    models[id]=dict(code=k,rate=int(rate),radii=values(k,'RADII'),ra=ra,dec=dec,w=w,terms=terms)
    print(id,m,len(terms),models[id]['radii'])
Path('src/satelliteData.json').write_text('{\n'+',\n'.join('  "' + key + '": '+json.dumps(data) for key,data in models.items())+'\n}\n')

# Evaluate only the records spanning the requested TDB times.
def records(k):
    for path in sorted(cache.glob(f'{k}-*.bin')):
        raw=np.memmap(path,dtype='<f8',mode='r')
        start,step,width=raw[:3]
        yield start, step,raw[3:].reshape(-1,int(width))

def evaluate(k,t):
    out=np.full((len(t),3),np.nan)
    for start,step,data in records(k):
        i=np.floor((t-start)/step).astype(int)
        mask=(i>=0)&(i<len(data))
        if not mask.any(): continue
        rec=data[i[mask]]
        u=(t[mask]-rec[:,0])/rec[:,1]
        coefficients=rec[:,2:].reshape(len(rec),3,-1).T
        out[mask]=np.polynomial.chebyshev.chebval(u,coefficients,tensor=False).T
    assert np.isfinite(out).all(),(k,t[~np.isfinite(out[:,0])][[0,-1]])
    return out

def generate(index):
    start=-36526+index*1024-190
    arrays=[]
    for model in models.values():
        k,rate=model['code'],model['rate']
        # Divide once using an absolute integer tick so overlaps round identically.
        t=(start*rate+np.arange(1404*rate+1))/rate*86400
        arrays.append((evaluate(k,t)-evaluate(k//100*100+99,t)).astype('<f4'))
    path=Path(f'public/orbits/{index}.bin')
    tmp=path.with_suffix('.tmp')
    tmp.write_bytes(b''.join(a.tobytes() for a in arrays))
    tmp.replace(path)

if __name__=='__main__':
    Path('public/orbits').mkdir(exist_ok=True)
    for i in range(72):
        generate(i)
        print(i,flush=True)
