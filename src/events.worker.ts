import { search, type Query } from './events'
import { orbits } from './orbits'

// A dedicated worker owns its orbit grid. Termination also cancels in-flight work.
self.onmessage=async({data}:{data:{request:number;q:Query}})=>{
  const {request,q}=data
  const start=performance.now()
  try{
    await orbits.prepare(q.ms)
    const ready=performance.now()
    const result=search(q,progress=>self.postMessage({request,progress}))
    self.postMessage({request,result,load:ready-start,compute:performance.now()-ready})
  }catch{self.postMessage({request,error:true})}
}
