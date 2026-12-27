import cfg from '../../data/skirmish.json'
import {WorldChanges} from '../../world/changes'
import type {World} from '../../world/model'
import {Simulation,type SimulationSystem} from '../systems'
import {WorkerSystem} from '../workers/system'
import {TerritorySystem} from '../territory/system'
import {Logistics} from '../logistics/system'
import {MilitarySystem} from '../military/system'
import {initial} from '../military/model'
import {resolve} from '../military/combat'
import {addPost,central,occupy,control} from '../military/capture'
import {basinMap,inspectBasin} from './map'
import {nation,settings,type Settings} from './settings'
import {Commander} from './planner'

export class Match implements SimulationSystem{
  readonly name='military'
  readonly players:WorkerSystem[]
  readonly minds:Commander[]
  readonly objective
  firstContact=0
  outcomeTick=0
  decisionsMs=0
  constructor(readonly options:Settings,a:WorkerSystem,b:WorkerSystem){
    this.players=[a,b]
    const world=a.changes.world
    this.objective={col:world.width/2,row:world.height/2}
    const north=a.military!,south=b.military!
    north.rival=south;south.rival=north
    south.data.posts=north.data.posts
    this.minds=this.players.map(s=>{
      s.match=this
      return new Commander(s,options,this.objective)
    })
    control(north)
  }
  modifier(owner:number,bonus:'archerDamage'|'swordArmour'){
    return this.options.equal?0:nation(this.options,owner)[bonus]
  }
  work(s:WorkerSystem,recipe:string,ticks:number){
    const group=nation(this.options,s.owner)
    return !this.options.equal&&group.crafts.includes(recipe)?Math.ceil(ticks*group.workPercent/100):ticks
  }
  dispose(){this.players[1].destroy()}
  update(world:World,tick:number,seconds:number){
    const [a,b]=this.players,army=a.military!,d=army.data,other=b.military!.data
    const start=performance.now()
    for(const bot of this.minds)if(bot.enabled)bot.think(tick)
    this.decisionsMs=performance.now()-start
    // Alternate movement priority, but commit hits from both rosters together.
    const first=tick%2
    this.players[first].update(world,tick,seconds)
    this.players[1-first].update(world,tick,seconds)
    for(const s of this.players)s.frontier!.grow()
    const before=d.fallen.length+other.fallen.length,owner=d.posts[0].owner
    resolve(army)
    if(!this.firstContact&&d.hits)this.firstContact=tick
    occupy(army)
    other.winner=d.winner;other.hold=d.hold
    if(d.winner&&!this.outcomeTick)this.outcomeTick=tick
    if(before!==d.fallen.length+other.fallen.length||owner!==d.posts[0].owner||this.postsChanged){
      for(const s of this.players)s.frontier!.vision.update(s)
      this.postsChanged=false
    }
    b.frontier!.vision.changed.clear()
  }
  postsChanged=false
  game(){
    const crew=this.players[0]
    return {crew,simulation:new Simulation(crew.changes.world,[this])}
  }
}

export function encounter(input:Settings){
  const config=settings.parse(input)
  const world=basinMap(config.seed,config.size,config.swap)
  const changes=new WorldChanges(world)
  const make=(id:number,common?:WorkerSystem)=>{
    const s=new WorkerSystem(changes,{count:cfg.population},undefined,undefined,false,id,common)
    new Logistics(s,undefined,true,false,cfg.opening[config.opening])
    new TerritorySystem(s,true)
    const m=new MilitarySystem(s,initial('peace'))
    for(const owner of [1,2]){
      const {color,name}=nation(config,owner)
      Object.assign(m.data.teams[owner],{name,color:config.nations[0]===config.nations[1]&&owner===2?cfg.sameColors:color})
    }
    m.data.begin=cfg.preparation
    return s
  }
  const a=make(1),b=make(2,a)
  const left=inspectBasin(a),right=inspectBasin(b)
  if(left.wood!==right.wood||left.stone!==right.stone||left.ore!==right.ore)throw Error('起點物資不對稱')
  const match=new Match(config,a,b)
  addPost(a.military!,{kind:'frontierFort',id:central,owner:0},match.objective,true)
  return match.game()
}
