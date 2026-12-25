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
 const trials=photos?[[128,20,1]]:smoke?[[128,20,1]]:[[256,1000,0,true],...[128,256,512].flatMap(n=>[20,100,500,1000].flatMap(count=>[1,0].map(f=>[n,count,f])))]
 if(resume&&!photos&&!smoke){
   const previous=JSON.parse(await readFile('docs/territory-final.json','utf8'))
   if(previous.cpu!==raw.cpu||previous.browser!==raw.browser) throw Error('測試環境不符')
   raw.resumed=raw.started
   Object.assign(raw,previous)
 }
 for(const [size,count,fog,comparison] of trials){
   if(repeat&&(size!==128||count>100))continue
   if(raw.samples.some(v=>v.size===size&&v.count===count&&v.fog===!!fog&&v.comparison===!!comparison))continue
   const page=await browser.newPage({viewport})
   const error=new Promise((_,fail)=>page.on('pageerror',fail))
   const ms=smoke?5500:comparison?90000:32000
   const url='http://127.0.0.1:'+port+'/?size='+size+'&count='+count+'&fog='+fog+'&ms='+ms+(comparison?'&comparison':'')+(photos?'&photos':'')
   await page.goto(url)
   await Promise.race([error,page.waitForFunction(()=>!!window.frontierSample||!!window.frontierStep,null,{timeout:ms+65000})])
   if(photos){
     const shot=async name=>{await page.waitForTimeout(900);await page.screenshot({path:'docs/territory-'+name+'.png'})}
     await shot('initial')
     await page.locator('#map-frame').screenshot({path:'docs/territory-mini.png'})
     for(const phase of ['walker','building','first','second']){
       console.log(phase,await page.evaluate(p=>window.frontierStep(p),phase))
       await shot(phase)
     }
     await page.locator('#frontier').click()
     await page.locator('#show-sight').click()
     await shot('panel')
     await page.setViewportSize({width:390,height:844})
     await shot('portrait')
   }else{
     const v=await page.evaluate(()=>window.frontierSample)
     if(v.balanceErrors||v.populationErrors||v.initial!==count)throw Error('工作量或帳本異常 '+JSON.stringify([size,count,v.seed,v.initial,v.balanceErrors,v.populationErrors]))
     console.log(size,count,fog,v.ticks,v.fps,v.buildings,v.deliveries,v.firstExpansion,v.firstRemoval)
     if(!raw.gpu)raw.gpu=await page.evaluate(()=>{const gl=document.querySelector('#world').getContext('webgl2');return gl?.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)})
     raw.samples.push(v)
     await writeFile(smoke?'tmp/frontier-smoke.json':repeat?'docs/territory-repeat.json':'docs/territory-final.json',JSON.stringify(raw,null,2)+'\n')
     if(!smoke&&size===256&&count===1000&&fog)await page.screenshot({path:'docs/territory-district.png'})
   }
   await page.close()
 }
}finally{await browser?.close();await server.close()}
