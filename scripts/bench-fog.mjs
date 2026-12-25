import { existsSync } from 'node:fs'
import { readFile,writeFile } from 'node:fs/promises'
import os from 'node:os'
import { build, preview } from 'vite'
import { chromium } from '@playwright/test'
const viewport={width:1440,height:900}
const options={mode:'territory-bench',build:{outDir:process.argv.includes('--photos')?'tmp/territory-photos':'tmp/territory-final',emptyOutDir:false},logLevel:'error'}
const photos=process.argv.includes('--photos'),smoke=process.argv.includes('--smoke')
const port=photos?4863:4864
const resume=process.argv.includes('--resume')
const repeat=process.argv.includes('--repeat')
await build(options)
const server=await preview({...options,preview:{host:'127.0.0.1',port,strictPort:true}})
let browser
try {
 browser=await chromium.launch({channel:existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')?'msedge':undefined,
 args:['--enable-precise-memory-info','--enable-unsafe-swiftshader']})
 const raw={started:new Date().toISOString(),browser:browser.version(),viewport,cpu:os.cpus()[0].model,ram:os.totalmem(),platform:os.release(),node:process.version,samples:[]}
 for(const fog of [true,false]){
   const page=await browser.newPage({viewport})
   await page.goto('http://127.0.0.1:'+port+'/?size=128&count=20&fog='+Number(fog)+'&ms=32000&profile')
   await page.waitForFunction(()=>!!window.frontierSample,null,{timeout:125000})
   const v=await page.evaluate(()=>window.frontierSample)
   console.log(v.fps,v.stages)
   raw.samples.push(v)
   await page.close()
 }
 await writeFile('docs/fog-'+(process.argv.includes('--before')?'before':'after')+'11.json',JSON.stringify(raw,null,2)+'\n')
}finally{await browser?.close();await server.close()}
