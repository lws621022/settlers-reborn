import {settings} from '../simulation/skirmish/settings'
import {mind} from '../simulation/skirmish/planner'
import {armySchema} from '../simulation/military/model'
import { mapLists, coverSchema, settingsSchema } from '../world/map-schema'
import v1 from './v1.json'
import { z } from 'zod'
import defs from '../data/buildings.json'
import { plans } from '../simulation/construction/placement'
import { roles, recipes } from '../simulation/economy/recipes'
import { materials } from '../simulation/logistics/inventory'
import type { SimulationState } from './schema'

const n = z.int().nonnegative(),
  id = z.int().positive(),
  b = z.boolean(),
  singleOwner = z.literal(1)
function format(version: 1 | 2 | 3 | 4 | 5 | 6, size = 128) {
  const owner=version===6?z.literal([1,2]):singleOwner
  const available=(k:string)=>version>=5||(!['barracks','watchtower','frontierFort'].includes(k)&&(version===4||k!=='expansionOutpost'))
  const actor=version>=5?z.literal([1,2]):owner
  const legacy = version === 1, area = size * size
  const seed = n.max(4294967295),
    gen = legacy ? z.literal([1, 2]) : version === 2 ? z.literal([1, 2, 3]) : version===6?z.literal([1,2,3,4,5]):z.literal([1, 2, 3, 4])
  const cell = z.strictObject({ col: n.max(size - 1), row: n.max(size - 1) }),
    tile = n.max(area - 1)
  const pos = z.number().nonnegative(),
    fraction = pos.max(1)

  const mat = z.enum(legacy ? v1.materials : materials),
    role = z.enum(legacy ? v1.roles : version<4 ? roles.filter(k=>k!=='explorer') : roles),
    stock = z.record(mat, n)
  const counts = { completed: n, failed: n, cancelled: n },
    priority = z.int().min(-2).max(2)
  const pair = <K extends z.ZodType, V extends z.ZodType>(k: K, v: V) => z.array(z.tuple([k, v]))
  const ids = z.array(id),
    key = z.string().regex(/^-\d+:[a-zA-Z]+(:\d+)?$/)
  const building = cell.extend({
    id,
    kind: z.enum(legacy ? v1.buildings : Object.keys(defs).filter(available)),
    owner,
    stage: z.enum(['foundation', 'frame', 'walls', 'roof']).optional(),
    supplies: z.array(mat).optional(),
    footprint: z.array(cell).min(1).max(20),
    entrances: z.array(cell).min(1).max(6),
  })
  const pile = cell.extend({ id, owner, kind: mat, reserved: n, capacity: id, amount: n })
  const field = cell.extend({
    farm: id,
    stage: z.enum(['tilled', 'sown', 'growing', 'ripe', 'stubble']),
    since: n,
    crop: z.literal('grain'),
    fertility: pos,
  })
  const resource = cell.extend({
    id: tile,
    kind: z.enum(['tree', 'stone', 'ore']),
    amount: n,
    growth: z.enum(['seedling', 'young']).optional(),
  })
  const world = z.strictObject({
    ...(version >= 3 ? { atlas: z.strictObject({
      settings: settingsSchema, ...mapLists(size), cover: z.array(coverSchema).length(area),
      mode: z.strictObject({free:b,fast:b,unlimited:b,outside:b}),
      grants: z.partialRecord(mat, n)
    }).optional() } : {}),
    width: z.literal(size),
    height: z.literal(size),
    seed,
    generatorVersion: gen,
    tiles: z
      .array(
        z.tuple([
          z.enum(['grass', 'forest', 'water', 'rock', 'mountain', 'sand']),
          z.number().min(-100).max(100),
          pos.max(100),
          pos.max(90),
          fraction,
          actor.nullable(),
        ])
      )
      .length(area),
    resources: z.array(resource).max(area),
    goods: z.array(pile).max(area),
    buildings: z.array(building).min(1).max(area),
    barriers: z.array(tile).max(area),
    changes: z.strictObject({ revision: n, pileId: n, fields: z.array(field).max(area) }),
  })

  const instruction = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('return'), buildingId: id }),
    z.strictObject({ kind: z.enum(['tree', 'stone', 'move', 'patrol']), cell }),
  ])
  const task = z.discriminatedUnion('kind', [
    ...instruction.options,
    ...(legacy ? [] : [z.strictObject({ kind: z.literal('survey'), cell, order: id })]),
    z.strictObject({
      kind: z.literal('harvest'),
      cell,
      material: z.enum(['log', 'stone']),
      node: cell,
      baseId: id.optional(),
    }),
    z.strictObject({ kind: z.enum(['grade', 'build']), cell, buildingId: id }),
    z.strictObject({ kind: z.literal('craft'), cell, buildingId: id, role, tool: mat.nullable() }),
    z.strictObject({ kind: z.literal('transfer'), cell, buildingId: id, role }),
    z.strictObject({ kind: z.enum(['plant', 'prepare', 'sow', 'reap']), cell, buildingId: id, plot: cell }),
    z.strictObject({ kind: z.enum(['pickup', 'deliver', 'approach']), cell, shipment: id }),
  ])
  const job = z.strictObject({
    id,
    owner:actor,
    priority: z.int(),
    task,
    created: n,
    workerId: id.optional(),
    assignee: id.optional(),
    spot: cell.optional(),
    retries: n,
    ready: n,
  })
  const pose = z.strictObject({ cell, next: cell.optional(), progress: fraction, passing: b })
  const worker = pose.extend({
    id,
    owner:actor,
    home: cell,
    speed: pos.positive().max(100),
    state: z.enum([
      'Idle',
      'SeekingJob',
      'WaitingPath',
      'Moving',
      'Working',
      'Blocked',
      'Returning',
      'Recovering',
    ]),
    profession: role,
    tool: mat.nullable(),
    cargo: z.strictObject({ kind: mat, amount: z.literal(1) }).nullable(),
    jobId: id.optional(),
    requestId: id.optional(),
    target: cell.optional(),
    path: z.array(cell).max(area + 2),
    cursor: n,
    direction: n.max(5),
    previous: pose,
    wait: n,
    stuck: n,
    delay: z.int(),
    lastJob: n,
    trips: n,
    detours: n,
    walk: pos,
  })
  const routes = z.strictObject({
    requested: n,
    processed: n,
    cancelled: n,
    totalWait: n,
    peak: n,
    queue: z.strictObject({
      serial: n,
      fifo: pair(id, z.strictObject({ start: cell, target: cell, profile: z.enum(['walker', 'carrier']) })),
    }),
    pending: z.array(z.strictObject({ id, worker: id, tick: n, jobId: id })),
    probes: pair(id, z.strictObject({ tick: n, shipment: id, purpose: z.enum(['check', 'recheck']) })),
  })
  const crew = z.strictObject({
    tick: n,
    arrived: n,
    blocked: n,
    shippingRetries: n,
    recoveries: n,
    recovered: n,
    autonomous: b,
    config: z.strictObject({
      count: n.max(1000),
      maxCount: id.max(1000),
      spawnCellsPerWorker: id,
      spawnStaggerTicks: id,
      speed: pos.positive().max(100),
      patrolRadius: id,
      pathBudget: id.max(1000),
      workTicks: id,
      idleTicks: n,
      yieldTicks: n,
      blockedTicks: id,
      retryTicks: id,
      maxRetries: n,
    }),
    dirty: b,
    removed: ids,
    workers: z.array(worker).min(1).max(area),
    traffic: z.strictObject({ passes: n, yields: n }),
    routes,
    jobs: z.strictObject({ serial: n, ...counts, jobs: z.array(job), pending: ids, spots: pair(tile, id) }),
    orders: z.array(z.strictObject({ worker: id, task: instruction.nullable() })),
    waiting: z.array(z.strictObject({ worker: id, job: id })),
  })

  const port = z.strictObject({
    id,
    building: id,
    capacity: n,
    port: z.enum(['warehouse', 'site', 'input', 'output']),
    stock,
    limit: stock,
    accepted: z.array(mat),
    active: b,
    priority,
    paused: b,
    receipts: pair(id, z.strictObject({ kind: mat, amount: id })),
    withdrawals: pair(id, mat),
  })
  const source = z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('pile'), pile: id, gone: pile.optional() }),
    cell.extend({ type: z.literal('port'), port: id, reserved: n, retired: building.optional() }),
  ])
  const shipment = z.strictObject({
    id,
    owner,
    kind: mat,
    amount: z.literal(1),
    worker: id,
    near: n.optional(),
    stalled: n.optional(),
    source: source.optional(),
    store: id,
    entrance: cell,
    priority: n,
    phase: z.enum(['checking', 'pickup', 'carrying', 'deliver']),
    probe: id.optional(),
    sourceReserved: b,
    capacityReserved: b,
    picked: n.optional(),
    job: id.optional(),
    version: n,
  })
  const shipping = z.strictObject({
    ...(legacy
      ? {}
      : {
          allocation: z.strictObject({
            enabled: b,
            reserve: stock,
            drain: n.max(9),
            orders: z.array(z.strictObject({ kind: mat, port: z.int().min(-1), value: n.max(99) })),
            shares: z.array(z.strictObject({ kind: mat, port: id, weight: id.max(9), sent: n })),
          }),
        }),
    serial: n,
    doorOrder: n,
    priorities: z.record(mat, id.max(3)),
    service: z.strictObject({ site: n, input: n, output: n, warehouse: n }),
    ...counts,
    gateTicks: n,
    gateMax: n,
    admissions: n,
    loadedReassignments: n,
    version: n,
    retry: pair(id, n),
    retries: pair(key, n),
    waitingSince: pair(key, n),
    lastStore: pair(id, id),
    rejected: pair(id, id),
    origins: z.array(z.strictObject({ worker: id, source })),
    pending: z.array(
      z.strictObject({
        id,
        phase: z.literal('waiting'),
        owner,
        source,
        kind: mat,
        amount: id,
        priority: n,
        created: n,
      })
    ),
    active: z.array(shipment),
  })
  const recipe = z.enum(legacy ? v1.recipes : Object.keys(recipes))
  const ledger = z.strictObject({
    initial: stock,
    produced: stock,
    extracted: stock,
    consumed: stock,
    delivered: stock,
    processed: stock,
    ingredients: stock,
    built: stock,
    salvaged: stock,
    external: stock,
    regenerated: stock,
    cycles: pair(recipe, z.strictObject({ count: id, used: stock, made: stock })),
  })
  const site = z.strictObject({
    building: id,
    materials: id.nullable(),
    level: n,
    work: n,
    paid: stock,
    cost: stock,
    state: z.enum(['Planned', 'Clearing', 'WaitingMaterials', 'Ready', 'Building', 'Completed']),
    paused: b,
    priority,
    range: n.max(12),
    jobs: ids,
    batches: n,
    operators: ids,
  })
  const construction = z.strictObject({
    serial: id,
    completed: n,
    cancelled: n,
    demolished: n,
    last: n,
    sites: z.array(site),
    commands: z.array(
      z.discriminatedUnion('type', [
        z.strictObject({
          type: z.literal('plan'),
          kind: z.enum(legacy ? v1.buildings.slice(1) : plans.filter(available)),
          center: cell,
        }),
        z.strictObject({ type: z.enum(['pause', 'priority', 'range', 'remove']), id, value: z.int() }),
      ])
    ),
  })
  const plant = z.strictObject({
    site: id,
    supply: id,
    product: id,
    recipe,
    ...(legacy ? {} : { switching: recipe.optional() }),
    paused: b,
    priority,
    slots: n,
    progress: n,
    started: n,
    activeTicks: n,
    missingInputs: n,
    missingStaff: n,
    blocked: n,
    lastTick: z.int().min(-1),
    retry: n,
  })
  const production = z.strictObject({
    plants: z.array(plant),
    orders: z.array(
      z.discriminatedUnion('key', [
        z.strictObject({ id, key: z.enum(['priority', 'slots', 'pause']), value: z.int() }),
        z.strictObject({ id, key: z.literal('recipe'), value: recipe }),
      ])
    ),
  })
  const population = z.strictObject({
    serial: n,
    initial: n,
    added: n,
    removed: version>=5?n:z.literal(0),
    targets: z.record(role, n),
    shortageSampleTicks: z.record(role, n),
    manual: z.array(role),
    queued: pair(role, n),
    homes: pair(id, z.strictObject({ remaining: n, next: n })),
    retry: pair(id, n),
    transferring: pair(id, id),
  })
  const cultivation = z.strictObject({
    trees: pair(tile, z.strictObject({ since: n, nursery: id })),
    claims: pair(tile, id),
    yields: z.strictObject({ planted: n, grown: n, reaped: n }),
    retry: pair(id, n),
  })
  const logistics = z.strictObject({
    ...(legacy
      ? {}
      : {
          industry: z.strictObject({
            nodes: z
              .array(
                cell.extend({
                  id: tile,
                  kind: z.enum(['coal', 'ironOre', 'goldOre', 'fish']),
                  ...(version<4?{owner}:{owner:z.null()}),
                  radius: id.max(12),
                  capacity: id,
                  left: n,
                  extracted: n,
                  renewed: n,
                  next: n,
                  known: b,
                  claims: ids,
                })
              )
              .max(area),
            serial: n,
            orders: z.array(cell),
            surveys: z.array(cell.extend({ id, done: b, job: id.optional(), retry: n })).max(area),
          }),
        }),
    modern: b,
    serial: id,
    cancelIds: ids,
    ports: z.array(port),
    construction,
    production,
    population: population.optional(),
    cultivation: cultivation.optional(),
    ledger,
    shipping,
    harvest: z.strictObject({
      ...counts,
      reserved: pair(tile, id),
      retry: pair(tile, n),
      nodes: z.array(tile),
    }),
  })
  const frontier=z.strictObject({
    initial:z.array(tile).max(area),fog:b,visible:n.max(area),
    sources:z.array(z.strictObject({id,reach:n.max(12),next:n,cells:z.array(tile).max(469)})).max(area),
    plans:z.array(z.strictObject({kind:z.enum(plans.filter(available)),center:cell,since:n,cancel:z.boolean().optional()})).max(area),
    exploration:z.strictObject({
      orders:z.array(z.union([z.strictObject({type:z.literal('target'),cell}),z.strictObject({type:z.enum(['auto','home','stop'])})])).max(65536),
      goals:z.array(z.strictObject({cell,attempts:n.max(2),job:id.optional(),retry:n,automatic:b})).max(65536),
      auto:b,next:n,failed:n,completed:n
    }),
    memory:z.array(z.strictObject({
      id:tile,tile:cell.extend({terrain:z.enum(['grass','forest','water','rock','mountain','sand']),height:pos.max(100),elevation:z.number().min(-100).max(100),slope:pos.max(90),owner:actor.nullable(),moisture:fraction}),
      resource:resource.optional(),field:field.optional(),cover:coverSchema.optional(),building:building.optional()
    })).max(area)
  })
  const military=z.strictObject({data:armySchema,memory:frontier.shape.memory,visible:n.max(area)})
  const stateSchema = z.strictObject({
    ...(version>=5?{military:military.nullable()}:{}),
    ...(version===6?{skirmish:z.strictObject({
      options:settings,minds:z.array(mind).length(2),firstContact:n,outcomeTick:n,
      second:z.strictObject({military,frontier,crew,logistics})
    }).optional()}:{}),
    ...(version>=4?{frontier:frontier.nullable()}:{}),
    player: z.strictObject({ id: singleOwner }),
    world,
    crew,
    logistics,
    clock: z.strictObject({
      tick: n,
      remainder: z.number().min(-1e-9).lt(0.05),
      speed: z.literal([0, 1, 2, 4]),
    }),
  })

  const headerSchema = z.strictObject({
    id: z.uuid(),
    name: z
      .string()
      .min(1)
      .max(60)
      .refine((s) => !!s.trim()),
    slot: z.enum(['manual', 'auto', 'quick']),
    createdAt: n.max(8640000000000000),
    modifiedAt: n.max(8640000000000000),
    gameVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    schemaVersion: z.literal(version),
    generatorVersion: gen,
    seed,
    tick: n,
    seconds: pos,
    population: n,
    buildings: id,
    thumbnail: z
      .string()
      .max(100000)
      .regex(/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/)
      .optional(),
    view: z
      .strictObject({
        x: z.number(),
        y: z.number(),
        zoom: pos.positive(),
        grid: b,
        borders: b,
        worker: id.optional(),
        building: id.optional(),
      })
      .optional(),
    state: z.custom<SimulationState>((x) => x !== null && typeof x === 'object'),
  })
  return { stateSchema, headerSchema }
}
export const legacySchema = format(1)
export const previousSchema = format(2)
export function atlasFormat(size:number){
  if(![64,128,256,512].includes(size))throw Error('歷史地圖尺寸異常')
  return format(3,size)
}
export function frontierFormat(size:number){
  if(![64,128,256,512].includes(size))throw Error('歷史地圖尺寸異常')
  return format(4,size)
}
export function militaryFormat(size:number){
  if(![64,128,256,512].includes(size))throw Error('歷史地圖尺寸異常')
  return format(5,size)
}
const standard = format(6)
export const headerSchema = standard.headerSchema
const schemas = new Map([[128, standard.stateSchema]])
export function stateSchema(size: number) {
  if (!schemas.has(size)) schemas.set(size, format(6,size).stateSchema)
  return schemas.get(size)!
}
