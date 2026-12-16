"""Fetch only relevant Type 2 DAF records from public JPL satellite files."""
from pathlib import Path
from urllib.request import Request, urlopen
import struct
import time
from concurrent.futures import ThreadPoolExecutor

cache = Path(__file__).resolve().parents[1] / 'reports' / 'kernels'
cache.mkdir(exist_ok=True, parents=True)
sources = {'mar099':[401,402,499], 'jup365':[501,502,503,504,599],
           'sat441':[601,602,603,604,605,606,608,699], 'ura182':[701,702,703,704,705,799],
           'nep098':[801,808,899], 'nep105':[802]}

def get(kernel,start,end):
    path = cache / f'{kernel}-{start}-{end}'
    if path.exists() and path.stat().st_size == end-start:
        return path.read_bytes()
    base = ('https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/satellites/' if kernel=='sat441'
            else 'https://ssd.jpl.nasa.gov/ftp/eph/satellites/bsp/')
    req=Request(base+kernel+'.bsp',headers={'Range':f'bytes={start}-{end-1}'})
    for attempt in range(4):
        try:
            with urlopen(req,timeout=90) as response:
                if not response.headers.get('Content-Range','').startswith(f'bytes {start}-{end-1}/'):
                    raise ValueError(response.headers.get('Content-Range'))
                data=response.read()
                if len(data)!=end-start:
                    raise ValueError(len(data))
                path.write_bytes(data)
                return data
        except Exception as error:
            print(kernel,start,end,error,flush=True)
            if attempt==3: raise
            time.sleep(2**attempt)

def extract(kernel, since=None):
    data=get(kernel,0,131072)
    j=struct.unpack_from('<i',data,76)[0]
    while j:
        off=(j-1)*1024
        summary=data[off:off+1024] or get(kernel,off,off+1024)
        j,_,n=map(int,struct.unpack_from('<ddd',summary))
        for i in range(n):
            a,b,k,c,frame,typ,s,e=struct.unpack_from('<dd6i',summary,24+i*40)
            if since is not None and a<since: continue
            if k not in sources[kernel]: continue
            assert frame==1 and typ==2 and c==k//100
            path=cache/f'{k}-{int(a)}.bin'
            if path.exists(): continue
            initial,interval,size,count=struct.unpack('<4d',get(kernel,e*8-32,e*8))
            first=max(0,int((-37000*86400-initial)/interval)-1)
            stop=min(int(count),int((37400*86400-initial)/interval)+2)
            if stop<=first: continue
            block=int(size)*8
            begin=(s-1)*8+block*first
            end=(s-1)*8+block*stop
            print(k,first,stop,(end-begin)//1000,'kB',flush=True)
            step=8*1024*1024
            records=b''.join(get(kernel,p,min(end,p+step)) for p in range(begin,end,step))
            path.write_bytes(struct.pack('<3d',initial+first*interval,interval,size)+records)

if __name__=='__main__':
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(extract,sources))
