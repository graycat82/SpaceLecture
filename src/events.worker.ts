import { calendar } from './calendar'
import { search, type Query } from './events'
import { orbits } from './orbits'

// A dedicated worker owns its orbit grid. Termination also cancels in-flight work.
self.onmessage=async({data}:{data:{request:number;q:Query;dates?:number[]}})=>{
  const {request,q}=data
  const start=performance.now()
  try{
    const dates=data.dates??[q.ms]
    const result:ReturnType<typeof search>={entries:[],notes:[],samples:0}
    let load=0
    for(const [i,ms] of dates.entries()){
      // Comparison dates can be in different orbit files.
      const before=performance.now()
      await orbits.prepare(ms)
      load+=performance.now()-before
      const part=(q.calendar?calendar:search)({...q,ms},n=>self.postMessage({request,progress:(i+n)/dates.length}))
      result.entries.push(...part.entries)
      result.samples+=part.samples
      for(const note of part.notes)if(!result.notes.includes(note))result.notes.push(note)
    }
    self.postMessage({request,result,load,compute:performance.now()-start-load})
  }catch{self.postMessage({request,error:true})}
}
