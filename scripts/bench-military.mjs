import {existsSync} from 'node:fs'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
import os from 'node:os'
import {build,preview} from 'vite'
import {chromium} from '@playwright/test'

const photos=process.argv.includes('--photos'),port=4867,viewport={width:1440,height:900}
const duration=process.argv.includes('--smoke')?2200:20000
const options={mode:'military-bench',build:{outDir:'tmp/military-view',emptyOutDir:false},logLevel:'error'}
await build(options)
const server=await preview({...options,preview:{host:'127.0.0.1',port,strictPort:true}})
let browser
const folder='docs/military'
await mkdir(folder,{recursive:true})
try{
 browser=await chromium.launch({channel:existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')?'msedge':undefined,
   args:['--enable-precise-memory-info','--enable-unsafe-swiftshader']})
 const report={started:new Date().toISOString(),browser:browser.version(),node:process.version,platform:os.release(),
  cpu:os.cpus()[0].model,ram:os.totalmem(),viewport,seed:808,scale:4,targetMs:duration,samples:[]}
 const errors=[]
 const open=async()=>{
   const p=await browser.newPage({viewport})
   p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
   await p.goto('http://127.0.0.1:'+port)
   await p.waitForFunction(()=>!!window.album)
   return p
 }
 if(photos){
   const page=await open()
   const take=async(name)=>{
     await page.waitForTimeout(530)
     await page.screenshot({path:folder+'/'+name+'.jpg',type:'jpeg',quality:91})
   }
   for(const phase of ['construction','delivery','training','company','fog','capture','battle','victory','defeat']){
     const row=await page.evaluate(k=>window.album(k),phase)
     console.log(row)
     report.samples.push(row)
     if(phase==='delivery')await page.locator('#workers').click()
     if(phase==='training'){await page.locator('#army').click();await page.locator('[data-tab=training]').click()}
     if(phase==='company'){
       await page.locator('[data-tab=orders]').click()
       await page.locator('#army-all').click()
       await page.mouse.move(320,201)
       await page.mouse.down()
       await page.mouse.move(1080,754,{steps:6})
       await take('box')
       await page.mouse.up()
       await page.locator('[data-tab=posts]').click()
       await take('posts')
       await page.locator('#army-close').click()
     }
     if(phase==='capture'){await page.locator('#army').click();await page.locator('[data-tab=posts]').click()}
     if(phase==='battle')await page.locator('#army-close').click()
     if(phase==='victory'||phase==='defeat')await page.locator('#resolution').waitFor({state:'visible'})
     await take(phase)
     if(phase==='victory'||phase==='defeat')await page.locator('#watch').click()
     if(phase==='company'){
       await page.setViewportSize({width:390,height:844})
       await page.locator('#army').click();await page.locator('#army-all').click()
       await take('mobile')
       await page.locator('#army-close').click()
       await page.setViewportSize(viewport)
     }
   }
   await page.close()
 }
 for(const n of photos?[800]:[20,100,300,500,800]){
   const page=await open()
   const file=await readFile('tmp/scale-'+n+'.json','utf8')
   const result=await page.evaluate(([file,ms])=>window.deploySample(file,ms),[file,photos?0:duration])
   console.log(n,result.initial,result.fps,result.attackers,result.peakInCooldown)
   report.samples.push(result)
   if(photos){
     await page.waitForTimeout(1200)
     await page.screenshot({path:folder+'/crowd.jpg',type:'jpeg',quality:92})
   }else{
     assert.equal(result.initial,[30,150,400,700,1000][report.samples.length-1])
     assert.equal(result.civilians,n)
     assert.equal(result.populationErrors+result.assetErrors,0)
     assert(result.to>result.from)
   }
   await page.close()
 }
 assert.deepEqual(errors,[])
 await writeFile(photos?folder+'/album.json':duration<10000?'tmp/army-smoke.json':'docs/v012-military-scale.json',JSON.stringify(report,null,2)+'\n')
}finally{await browser?.close();await server.close()}
