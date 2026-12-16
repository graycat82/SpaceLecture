import { chromium } from 'playwright'
import { build, preview } from 'vite'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { cpus, totalmem, release, platform } from 'node:os'
import assert from 'node:assert/strict'

// The precision diagnostic is deliberately absent from the published site.
const outDir='reports/precision'
await build({build:{outDir,rolldownOptions:{input:'precision.html'}}})
await copyFile('site.json',outDir+'/site.json')
const server = await preview({ build:{outDir},preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  const dir = 'reports'
  await mkdir(dir, { recursive: true })
  browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()) })
  await page.goto(new URL('precision.html', server.resolvedUrls.local[0]).href)
  await page.waitForSelector('dd:not(:empty)', { timeout: 10000 })
  await page.screenshot({ path: dir + '/orbit.png' })
  const result = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas')
    const gl = canvas.getContext('webgl2')
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const input = document.querySelector('input')
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const samples = []
    // Read in the render callback before the WebGL drawing buffer is discarded.
    const capture = zoom => new Promise(resolve => {
      input.value = zoom
      window.addEventListener('space-frame', ({ detail }) => {
        ctx.drawImage(canvas, Math.floor(canvas.width/2)-14, Math.floor(canvas.height/2)-14, 28, 28, 0, 0, 28, 28)
        const data = ctx.getImageData(0, 0, 28, 28).data
        let x = 0, y = 0, count = 0, red = 0
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] > 220 && data[i+1] < 75) red++
          if (data[i] > 220 && data[i+1] > 160 && data[i+2] < 175) {
            count++
            x += (i/4) % 28
            y += Math.floor(i/112)
          }
        }
        samples.push({ zoom, ...detail, red, count, x: x / count, y: y / count })
        resolve()
      }, { once: true })
    })
    const initial = input.value
    for (let i = 1000; i >= 0; i -= 5) await capture(i)
    for (let i = 0; i < 20; i++) await capture(0)
    const resources = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')]
      .map(e => ({ name: new URL(e.name).pathname, bytes: e.transferSize }))
    return { samples, initial, resources, gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
      width: canvas.width, height: canvas.height, userAgent: navigator.userAgent }
  })
  await page.screenshot({ path: dir + '/eye.png' })
  const { samples, ...environment } = result
  const drift = Math.max(...['x','y'].map(key => {
    const values = samples.map(s => s[key])
    return Math.max(...values) - Math.min(...values)
  }))
  const report = { ...environment, drift, cpu: cpus()[0].model, ram: totalmem(), os: platform() + ' ' + release(),
    browser: browser.version(), first: samples[0], last: samples.at(-1), errors, runs: [] }
  console.log(report)
  await writeFile(dir + '/zoom.json', JSON.stringify(samples))
  assert.equal(errors.length, 0)
  assert.ok(samples.every(s => s.count && !s.red && s.geometries === 2) && drift < 1)
  assert.ok(samples[0].height > 4e9 && samples.at(-1).height === 0.0017)
  assert.ok(result.resources.some(r => r.name === '/SpaceLecture/site.json' && r.bytes > 0))
  assert.ok(result.resources.some(r => r.name.startsWith('/SpaceLecture/assets/') && r.name.endsWith('.js')))
  const duration = Number(process.env.BENCH_SECONDS || 60)
  for (let i = 0; i < (duration === 60 ? 3 : 1); i++) {
    const run = await page.evaluate(async ({ initial, duration }) => {
      document.querySelector('input').value = initial
      const start = performance.now() + (duration === 60 ? 10000 : 500)
      return new Promise(resolve => {
        const times = []
        function sample({ detail }) {
          if (detail.now < start) return
          times.push(detail.now)
          const elapsed = detail.now - times[0]
          if (elapsed < duration * 1000) return
          window.removeEventListener('space-frame', sample)
          const ms = times.slice(1).map((v,j) => v - times[j]).sort((a,b) => a-b)
          resolve({ frames: ms.length, elapsed, fps: ms.length * 1000 / elapsed,
            median: ms[Math.floor(ms.length / 2)], p95: ms[Math.floor(ms.length * .95)],
            max: ms.at(-1), calls: detail.calls, textures: detail.textures })
        }
        window.addEventListener('space-frame', sample)
      })
    }, { initial: result.initial, duration })
    report.runs.push(run)
    console.log(run)
    await writeFile(dir + '/browser.json', JSON.stringify(report, null, 2))
  }
  assert.equal(errors.length, 0)
} finally {
  await browser?.close()
  await server.close()
}
