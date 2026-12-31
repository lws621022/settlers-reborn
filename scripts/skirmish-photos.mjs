import {chromium,expect} from '@playwright/test'
import {existsSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {preview,createServer} from 'vite'

const edge=existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
const folder='docs/skirmish'
await mkdir(folder,{recursive:true})
const browser=await chromium.launch({channel:edge?'msedge':undefined,args:['--enable-unsafe-swiftshader']})
const address={host:'127.0.0.1',port:4876,strictPort:true}
const url='http://127.0.0.1:4876/?seed=240618'
const viewport={width:1440,height:900}
const errors=[]
const open=async(size=viewport)=>{
  const page=await browser.newPage({viewport:size})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('dialog',d=>d.accept())
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000})
  await expect(page.locator('#menu')).toBeVisible({timeout:90000})
  const el=id=>page.locator('#'+id)
  const take=async name=>{
    await page.waitForTimeout(360)
    await page.screenshot({path:folder+'/'+name+'.jpg',type:'jpeg',quality:94})
    console.log(name)
  }
  await el('menu').click()
  await expect(el('save-message')).toContainText('遊戲已暫停',{timeout:20000})
  return {page,el,take}
}

async function album(){
  const server=await preview({preview:address})
  try{
    for(const mobile of [false,true]){
      const {page,el,take}=await open(mobile?{width:390,height:844}:viewport)
      await el('skirmish').click()
      if(mobile){
        await el('your-clan').selectOption('cliff')
        await el('their-clan').selectOption('amber')
      }
      await take(mobile?'setup-mobile':'setup')
      await el('duel-start').click()
      await expect(el('objective')).toContainText('準備期')
      await el('army').click()
      await page.waitForTimeout(1900)
      await take(mobile?'town-mobile':'opening')
      await page.close()
    }
    for(const id of ['town','battle','victory','defeat']){
      const {page,el,take}=await open()
      await el('save-file').setInputFiles('tmp/duel-'+id+'.settlers.json')
      await expect(el('save-message')).toContainText('已匯入',{timeout:30000})
      await el('load-game').click()
      await expect(el('save-menu')).toBeHidden({timeout:30000})
      await expect(el('edition')).toHaveText('琥珀河盟')
      await expect(el('notice')).toBeHidden()
      if(id==='victory'||id==='defeat'){
        await expect(el('resolution')).toBeVisible()
        await expect(el('verdict')).toHaveText(id==='victory'?'勝利':'失敗')
        await expect(el('battle-summary')).toContainText('赤崖守軍')
        await take(id)
        if(id==='victory'){
          await el('rematch').click()
          await expect(el('objective')).toContainText('準備期')
          await expect(el('worker-count')).toHaveText('20')
        }else{
          await el('war-menu').click()
          await expect(el('save-menu')).toBeVisible()
        }
      }else{
        if(id==='battle'){
          await el('army').click()
          await el('army-all').click()
          await expect(el('squad')).toContainText(/選取 [1-9]/)
        }
        await take(id)
      }
      await page.close()
    }
  }finally{await server.close()}
}

async function debug(){
  const server=await createServer({server:address})
  try{
    await server.listen()
    const {page,el,take}=await open()
    await el('skirmish').click()
    await expect(el('duel')).toBeVisible()
    await el('duel-start').click()
    await expect(el('objective')).toContainText('準備期')
    await el('army').click()
    await expect(el('ai-log')).toBeHidden()
    await el('ai-trace').locator('summary').click()
    await expect(el('ai-log')).toContainText('施工')
    await take('debug')
    await page.close()
  }finally{await server.close()}
}
try{
  // Vite preview sets NODE_ENV=production. Keep development in its own process.
  if(process.argv.includes('--debug'))await debug()
  else await album()
  expect(errors).toEqual([])
}finally{await browser.close()}
