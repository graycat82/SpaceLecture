import { defineConfig } from 'vite'

export default defineConfig({
  base: '/SpaceLecture/',
  build: { rolldownOptions: { input: ['index.html', 'precision.html', 'credits.html'] } },
})
