import { defineConfig } from 'vite'
import { randomUUID } from 'node:crypto'

const revision=process.env.GITHUB_SHA||randomUUID()

export default defineConfig({
  base: process.env.PAGES_BASE||'/SpaceLecture/',
  define:{'import.meta.env.VITE_REVISION':JSON.stringify(revision)},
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
