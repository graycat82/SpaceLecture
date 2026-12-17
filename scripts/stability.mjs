import {spawn} from 'node:child_process'
import {once} from 'node:events'

// Keep wall-clock benchmarks independent of the deployment gate.
async function run(name,options={}){
  console.log(name,options)
  const child=spawn(process.execPath,['scripts/'+name+'.mjs'],{
    stdio:'inherit',env:{...process.env,...options}
  })
  const [code]=await once(child,'exit')
  if(code!==0)throw Error(name+' exited '+code)
}
const suite=process.argv[2]
switch(suite){
  case 'desktop': await run('endurance');break
  case 'touch': await run('endurance',{MOBILE:'1'});break
  case 'browsers':
    for(const name of ['boundaries','pressure','graphics','recovery','calendar','places','transitions','passage-frames','lessons','events','tools','systems','explore','accessibility'])
      await run(name)
    for(const name of ['calendar','mobile'])await run(name,{BROWSER:'webkit'})
    break
  case 'performance':
  case 'parallel': {
    const bench=MOBILE=>run('performance',{BENCH:'1',MOBILE,RUN_DIR:'reports/'+suite+(MOBILE?'-phone':'-pc')})
    if(suite==='performance'){await bench('');await bench('1')}
    else await Promise.all([bench(''),bench('1')])
    break
  }
  default: throw Error('Unknown suite '+suite)
}
