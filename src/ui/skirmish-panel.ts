import './skirmish.css'
import rules from '../data/skirmish.json'
import military from '../data/military.json'
import {settings,defaults,type Settings} from '../simulation/skirmish/settings'
import type {Match} from '../simulation/skirmish/match'
import {byId} from './hud'

const select=(id:string)=>byId<HTMLSelectElement>(id)
const color=(n:number)=>'#'+n.toString(16).padStart(6,'0')
type Clan=Settings['nations'][number]

// Original pennants. The shield, wheat ears and peak are drawn in a shared 64 × 80 grid.
function standard(k:Clan,tint:number){
  const crest=k==='amber'?
    '<g stroke="#ffdb86" stroke-width="2" fill="#ffdf95"><path d="M30 54 Q18 32 24 19 M34 54 Q46 32 40 19" fill="none"/>'+
    [0,1,2].map(i=>'<path transform="translate(0 '+(i*6)+')" d="M22 25l-5-6 1 5 4 3 6-6-1 4-5 3M42 25l5-6-1 5-4 3-6-6 1 4 5 3"/>').join('')+
    '<path d="M14 48q9-6 18 0t18 0m-36 5q9-6 18 0t18 0" fill="none"/></g>':
    '<path d="M12 45l12-18 5 7 8-15 16 26-15-14-8 14-6-8zM17 48h30l-5 5H22zm10 9h10l-5 5z" fill="#ffe0a1"/>'
  return '<svg viewBox="0 0 64 80" aria-hidden="true"><path d="M8 7h48v46L32 74 8 53z" fill="'+color(tint)+'" stroke="#cca063" stroke-width="2"/>'+
    '<path d="M12 10h40v41L32 69 12 51z" fill="none" stroke="#ffe2a6" opacity=".7"/><path d="M32 8v64L9 52V8" fill="#0e1d31" opacity=".18"/>'+
    crest+'<path d="M3 6h58" stroke="#f1c57c" stroke-width="4" stroke-linecap="round"/><path d="M32 8l3 4-3 4-3-4z" fill="#ffdf95"/></svg>'
}

export class SkirmishPanel{
  private dialog=byId<HTMLDialogElement>('duel')
  private sides=['your','their']
  constructor(begin:(options:Settings)=>void){
    const d=defaults()
    for(const [i,id] of this.sides.entries()){
      const menu=select(id+'-clan')
      for(const [key,t] of Object.entries(rules.teams))menu.add(new Option(t.name,key))
      menu.value=d.nations[i]
    }
    for(const [key,l] of Object.entries(rules.difficulty))select('ai-level').add(new Option(l.name,key))
    select('ai-level').value=d.levels[1]
    for(const n of rules.sizes)select('duel-size').add(new Option(n+' × '+n,String(n)))
    select('duel-goal').add(new Option('控制中央據點 '+military.hold/20+' 秒','center'))
    byId('skirmish').onclick=()=>{this.preview();this.dialog.showModal()}
    byId('duel-close').onclick=()=>this.dialog.close()
    this.dialog.onchange=()=>this.preview()
    byId<HTMLFormElement>('duel-form').onsubmit=e=>{
      e.preventDefault()
      const options=settings.parse({...d,seed:byId<HTMLInputElement>('duel-seed').valueAsNumber,
        size:+select('duel-size').value,opening:select('duel-goods').value,goal:select('duel-goal').value,
        nations:this.sides.map(id=>select(id+'-clan').value),levels:[d.levels[0],select('ai-level').value],
        swap:select('duel-side').value==='east'})
      this.dialog.close()
      begin(options)
    }
  }
  private preview(){
    const ids=this.sides.map(id=>select(id+'-clan').value as Clan)
    for(const [i,id] of this.sides.entries()){
      const k=ids[i],t=rules.teams[k]
      byId(id+'-flag').innerHTML=standard(k,i===1&&k===ids[0]?rules.sameColors:t.color)
      byId(id+'-traits').textContent=(k==='amber'?'磨粉、烘焙與製弓':'採煤、煉鐵與鍛劍')+'工時 −'+(100-t.workPercent)+'%\n'+
        (k==='amber'?'弓兵傷害 +'+t.archerDamage:'劍士護甲 +'+t.swordArmour)
    }
    const o=rules.opening[select('duel-goods').value as Settings['opening']]
    byId('duel-rules').textContent='雙方各 '+rules.population+' 位居民，無預備軍隊'
    byId('duel-brief').textContent='各有原木 '+o.log+'、石材 '+o.stone+'、木板 '+o.plank+'。先建設產業、鍛造武器，再於兵營招募。第 '+Math.floor(rules.preparation/1200)+' 分 '+rules.preparation/20%60+' 秒起計算據點控制時間。'
  }
  reset(m?:Match){
    const box=byId('duel-banners'),trace=byId<HTMLDetailsElement>('ai-trace')
    trace.open=false;trace.hidden=!import.meta.env.DEV||!m
    byId('ai-log').textContent=''
    box.replaceChildren();box.hidden=!m
    byId('battle-name').textContent=m?'雙 城 河 谷':'雙 河 邊 境'
    if(!m)return
    for(const [i,k] of m.options.nations.entries()){
      const b=document.createElement('div')
      b.innerHTML=standard(k,m.players[0].military!.data.teams[i+1].color)
      b.append((i?'敵方':'我方')+' · '+rules.teams[k].name)
      box.append(b)
    }
  }
  debug(m?:Match){
    if(!import.meta.env.DEV||!m||!byId<HTMLDetailsElement>('ai-trace').open)return
    const b=m.minds[1].state,s=m.players[1],l=s.logistics!,a=s.military!.data,p=l.population!.counts()
    const stock=(k:'log'|'stone'|'iron'|'sword'|'bow')=>l.stores.reduce((n,v)=>n+v.free(k),0)
    byId('ai-log').textContent=[
      rules.difficulty[m.options.levels[1]].name+' · '+b.cycles+' 次決策　下次 '+b.next,
      b.objective+' ／ '+b.reason,'規劃 '+(b.plan||'檢視需求')+'　缺口 '+(b.shortage||'無'),
      '人口 '+s.residents+'　搬運 '+p.porter+'　施工 '+p.builder+'　一般 '+p.general,
      '原木 '+stock('log')+'　石材 '+stock('stone')+'　鐵 '+stock('iron')+'　劍 '+stock('sword')+'　弓 '+stock('bow'),
      '軍隊 '+a.units.length+'　訓練 '+a.queue.length+'　待補 '+b.needed,
      '戰術 '+({prepare:'偵察與守備',muster:'向谷口集結',attack:'攻占中央',defend:'回防',recover:'撤回重整',hold:'守住據點'})[b.mode],
      ...b.log
    ].join('\n')
  }
  report(m?:Match){
    const box=byId('battle-summary')
    box.hidden=!m
    if(!m)return
    box.textContent=m.players.map(s=>{
      const a=s.military!.data,l=s.logistics!
      return a.teams[s.owner].name+'　人口 '+s.residents+'　完工 '+l.construction.completed+'　交付 '+l.shipping.completed+
        '\n劍士招募 '+a.trained.sword+'　弓兵招募 '+a.trained.bow+'　陣亡 '+a.fallen.length
    }).join('\n\n')
  }
}
