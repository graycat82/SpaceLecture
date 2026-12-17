import { defineConfig } from 'vite'
import { readdirSync, readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'

const revision=process.env.GITHUB_SHA||randomUUID()

// Pin stable public URLs to the exact bytes expected by this build and its worker.
const files=['stars.json',...['maps','orbits'].flatMap(dir=>readdirSync('public/'+dir).map(name=>dir+'/'+name))]
const integrity=Object.fromEntries(files.map(file=>[file,
  'sha256-'+createHash('sha256').update(readFileSync('public/'+file)).digest('base64')]))

export default defineConfig({
  base: process.env.PAGES_BASE||'/SpaceLecture/',
  define:{'__INTEGRITY__':JSON.stringify(integrity),'import.meta.env.VITE_REVISION':JSON.stringify(revision)},
  plugins:[{
    name:'deployment-revision',
    generateBundle(){
      this.emitFile({type:'asset',fileName:'version.json',source:JSON.stringify({revision})})
    },
  }],
  build: {
    license:{fileName:'licenses.txt'},
    rolldownOptions: {
      input: ['index.html', 'credits.html'],
      // Retain stable vendor URLs when only the application or release ID changes.
      output:{codeSplitting:{includeDependenciesRecursively:false,groups:[
        {name:'three-core',test:/three[\\/]build[\\/]three\.core\.js$/},
        {name:'three-webgl',test:/three[\\/]build[\\/]three\.module\.js$/},
        {name:'astronomy',test:/[\\/]astronomy-engine[\\/]/},
      ]}},
    },
  },
})
