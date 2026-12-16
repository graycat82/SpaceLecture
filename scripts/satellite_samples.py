"""Evaluate native Type 2 series via CSPICE independently of the grid builder."""
import json
from pathlib import Path
import numpy as np
import spiceypy as sp
from satellite_data import records,models,rows

def state(k,day):
    t=day*86400
    for start,step,data in blocks[k]:
        i=int(np.floor((t-start)/step))
        if 0<=i<len(data):
            rec=data[i].copy()
            coeff=rec[2:].reshape(3,-1)
            return np.array([sp.chbint(c,len(c)-1,rec[:2],t) for c in coeff])
    raise ValueError((k,day))

samples={}
for row in rows:
    code,id,_,_,period,rate=row.split()
    k=int(code)
    parent=k//100*100+99
    blocks={n:list(records(n)) for n in [k,parent]}
    def relative(t):
        return state(k,t)-state(parent,t)
    # Locate maximum sampled speed over two full revolutions.
    fastest=max(np.linspace(9100.001,9100.001+2*float(period),801),
                key=lambda t:np.linalg.norm(relative(t)[:,1]))
    dates=[-36524.4999,36889.499,fastest,fastest+.5/int(rate)]
    for i in [1,18,45,71]:
        edge=-36526+i*1024
        dates.extend([edge-1/86400,edge+1/86400,edge-512+.5/int(rate)])
    samples[id]=[]
    for day in dates:
        p,v=relative(day).T
        axes=None if k==802 else sp.pxform('IAU_'+id.upper(),'J2000',day*86400).T.flatten().tolist()
        samples[id].append(dict(tt=day,p=p.tolist(),v=v.tolist(),axes=axes))
    print(id,flush=True)
Path('tests/fixtures/satellites.json').write_text(json.dumps(samples,indent=1)+'\n')
