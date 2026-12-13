import { chromium } from '@playwright/test'
import { build, preview } from 'vite'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'

// Separate tracing run. Keep only aggregate event names and timings for our ephemeral benchmark tab.
const options = { mode: 'logistics-bench', build: { outDir: 'tmp/profile-start', emptyOutDir: false }, logLevel: 'warn' }
await build(options)
const server = await preview({ ...options, preview: { host:'127.0.0.1', port:4843, strictPort:true } })
const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
let browser
try {
  browser = await chromium.launch({ channel: edge ? 'msedge' : undefined, args: ['--enable-precise-memory-info','--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({ viewport: {width:1440,height:900} })
  const traces = [], gaps = []
  const client = await page.context().newCDPSession(page)
  client.on('Tracing.dataCollected', ({value}) => {
    for (const {name,ts,dur,pid,tid,ph} of value) {
      if (name === 'settlement.frame' || (ph === 'X' && dur > 50)) traces.push({name,ts,dur,pid,tid})
    }
  })
  page.on('console', m => { if (m.text().startsWith('gap ')) gaps.push(JSON.parse(m.text().slice(4))) })
  await client.send('Tracing.start',{ categories:'devtools.timeline,blink.user_timing,v8,gpu,disabled-by-default-v8.gc',
    transferMode:'ReportEvents' })
  await page.goto('http://127.0.0.1:4843/?seed=240618&scenario=standard&trace=1')
  await page.waitForFunction(() => performance.getEntriesByName('settlement.frame').length >= 240)
  const done = new Promise(resolve => client.once('Tracing.tracingComplete',resolve))
  await client.send('Tracing.end')
  await done
  const marks = traces.filter(e => e.name === 'settlement.frame').sort((a,b) => a.ts-b.ts)
  if (marks.length < 240) throw Error('Missing frame markers')
  const events = traces.filter(e => e.dur)
  const spans = []
  for (let i=1;i<marks.length;i++) {
    const start = marks[i-1], end = marks[i]
    if (end.ts-start.ts < 100000) continue
    const overlapping = events.filter(e => e.ts < end.ts && e.ts + e.dur > start.ts)
      .map(e => ({name:e.name, thread:e.pid !== start.pid ? 'other process' : e.tid === start.tid ? 'main' : 'renderer worker',
        overlapMs: (Math.min(e.ts+e.dur,end.ts)-Math.max(e.ts,start.ts))/1000}))
      .sort((a,b)=>b.overlapMs-a.overlapMs)
    spans.push({ frame:i, gapMs:(end.ts-start.ts)/1000,
      longest:overlapping.filter(e=>e.overlapMs>1).slice(0,12),
      longestGC:overlapping.find(e=>/majorGC|minorGC|V8.GC|GarbageCollect/i.test(e.name)) ?? null,
      longestShader:overlapping.find(e=>/shader|compileprogram|linkprogram/i.test(e.name)) ?? null })
  }
  const report = {browser:browser.version(), seed:240618, workers:20, viewport:page.viewportSize(), frames:marks.length, gaps, spans}
  await writeFile('docs/frame-trace.json', JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify(report))
} finally {
  await browser?.close()
  await server.close()
}
