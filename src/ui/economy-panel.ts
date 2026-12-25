import './economy.css'
import cfg from '../data/economy.json'
import defs from '../data/buildings.json'
import rules from '../data/logistics.json'
import { roles, recipes, toolFor, entries } from '../simulation/economy/recipes'
import { materials, quantities, type Stock } from '../simulation/logistics/inventory'
import type { Profession } from '../simulation/workers/model'
import type { Logistics } from '../simulation/logistics/system'
import type { MapSession } from '../session'
import { picture } from './construction-panel'
import { SurveyPanel, category } from './survey-panel'
import { index } from '../world/hex'
import { byId } from './hud'

const mat = rules.materials
const label = (q: Partial<Stock>) =>
  entries(q)
    .filter(([, n]) => n)
    .map(([k, n]) => mat[k].name + ' ' + n)
    .join(' ＋ ')
const put = (id: string, text: string | number) => {
  const el = byId(id)
  if (el.textContent !== String(text)) el.textContent = String(text)
}
const options = (values: string[], offset = 0) =>
  values.map((v, i) => '<option value="' + (i + offset) + '">' + v + '</option>').join('')
const select = (id: string, value: number | string) => {
  const el = byId<HTMLSelectElement>(id)
  if (el !== document.activeElement && el.value !== String(value)) el.value = String(value)
}
const tabs = ['jobs', 'goods', 'plants', 'survey']

export class EconomyPanel {
  private readonly panel = byId('economy-panel')
  private readonly toggle = byId('economy')
  private get l() {
    return this.session().crew.logistics
  }
  readonly survey: SurveyPanel
  private tab = 'jobs'
  private roster = ''
  private elapsed = 0
  private last = 0
  private samples: { tick: number; made: Stock; used: Stock; trees: number }[] = []

  constructor(
    private session: () => MapSession,
    private visit: (id: number) => void
  ) {
    this.survey = new SurveyPanel(session, () => this.close())
    byId('industry-filter').onchange = () => this.update(500)
    const drain = byId<HTMLSelectElement>('drain-priority')
    drain.onchange = () => {
      this.l?.shipping.allocation.request('log', -1, Number(drain.value))
      drain.blur()
      this.queued()
    }
    this.toggle.onclick = () => {
      if (!this.panel.hidden) {
        this.close()
        return
      }
      for (const key of ['close-crew', 'close-stock', 'close-build', 'close-paths']) byId(key).click()
      this.panel.hidden = false
      this.toggle.setAttribute('aria-expanded', 'true')
      this.show(this.tab)
    }
    byId('economy-close').onclick = () => this.close()
    for (const id of ['workers', 'stock', 'build', 'paths'])
      byId(id).addEventListener('click', () => this.close())
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close()
    })
    for (const el of document.querySelectorAll<HTMLButtonElement>('[data-eco]'))
      el.onclick = () => this.show(el.dataset.eco!)
    byId('eco-jobs-list').innerHTML = roles
      .map((r) => {
        const tool = toolFor(r),
          name = cfg.roles[r].name
        return `<div class="job-line"><div><strong>${name}</strong><small id="reason-${r}">${tool ? mat[tool].name : '免工具'}</small></div>
        <b id="actual-${r}"></b><div class="stepper"><button id="less-${r}" aria-label="減少${name}">−</button>
        <input type="number" id="target-${r}" min="0" max="1000" aria-label="${name}目標"><button id="more-${r}" aria-label="增加${name}">＋</button></div></div>`
      })
      .join('')
    for (const r of roles) {
      const input = byId<HTMLInputElement>('target-' + r)
      const apply = (n: number) => {
        if (!this.l?.population) return
        if (!Number.isSafeInteger(n) || n < 0 || n > this.l.s.config.maxCount)
          n = this.l.population.targets[r]
        input.value = String(n)
        this.l.population.target(r, n)
        this.queued()
      }
      input.onchange = () => {
        apply(input.valueAsNumber)
        input.blur()
      }
      input.onkeydown = (e) => {
        if (e.key === 'Enter') input.blur()
      }
      byId('less-' + r).onclick = () => apply(Math.max(0, Number(input.value) - 1))
      byId('more-' + r).onclick = () => apply(Number(input.value) + 1)
    }
    byId('eco-items').innerHTML = materials
      .map(
        (k) =>
          '<tr><th>' +
          mat[k].name +
          '</th>' +
          Array.from({ length: 11 }, (_, i) => '<td id="flow-' + k + i + '"></td>').join('') +
          '<td><select id="flow-' +
          k +
          '" aria-label="' +
          mat[k].name +
          '配送">' +
          options(['低', '普通', '高'], 1) +
          '</select></td><td><input class="reserve" type="number" min="' +
          (k === 'iron' ? 1 : 0) +
          '" max="99" id="reserve-' +
          k +
          '" aria-label="' +
          mat[k].name +
          '最低保留"></td></tr>'
      )
      .join('')
    for (const k of materials) {
      const keep = byId<HTMLInputElement>('reserve-' + k)
      keep.onchange = () => {
        this.l?.shipping.allocation.request(k, 0, keep.valueAsNumber)
        keep.blur()
        this.queued()
      }
      const el = byId<HTMLSelectElement>('flow-' + k)
      el.onchange = () => {
        if (!this.l) return
        this.l.shipping.priorities[k] = Number(el.value)
        const other = document.getElementById(k + '-priority') as HTMLSelectElement | null
        if (other) other.value = el.value
        el.blur()
      }
    }
    this.reset()
  }

  private queued() {
    put(
      'eco-message',
      this.session().simulation.speed ? '已排入指令，工作結束後調整人力。' : '已排入指令，恢復遊戲後生效。'
    )
  }

  private show(tab: string) {
    this.tab = tab
    for (const k of tabs) byId('eco-' + k).hidden = tab !== k
    for (const btn of document.querySelectorAll<HTMLElement>('[data-eco]'))
      btn.setAttribute('aria-pressed', String(btn.dataset.eco === tab))
    put(
      'eco-message',
      tab === 'jobs'
        ? '左側為現有人數，右側為目標。缺人時請先增建住宅或調低其他職業目標。'
        : tab === 'plants'
          ? '配方切換會重置工時，異種原料交由搬運工退回。同優先的工廠按各項權重分料。'
          : tab === 'survey'
            ? '黑色為煤炭，紅色為鐵礦，金色為金礦，叉號表示空區或耗盡。'
            : '保留量限制工廠領料。工地仍可取材，工具工坊可使用保留的鐵錠。'
    )
    this.update(500)
  }

  close() {
    this.panel.hidden = true
    this.toggle.setAttribute('aria-expanded', 'false')
  }

  reset() {
    this.close()
    this.tab = 'jobs'
    this.survey.cancel()
    byId<HTMLSelectElement>('industry-filter').value = ''
    this.samples = []
    this.last = -20
    this.roster = ''
    this.toggle.hidden = !this.l?.population
    byId('eco-industries').replaceChildren()
    for (const r of roles)
      byId<HTMLInputElement>('target-' + r).value = String(this.l?.population?.targets[r] ?? 0)
  }

  private people(l: Logistics) {
    const pop = l.population!,
      counts = pop.counts()
    let idle = 0,
      short = 0
    for (const w of l.s.workers) if (w.owner===1&&!w.duty&&!w.jobId && !l.shipping.get(w) && !w.next && !w.cargo) idle++
    for (const role of roles) {
      const n = counts[role],
        need = pop.shortage(role, n)
      short += need
      if (this.tab !== 'jobs') continue
      put('actual-' + role, n + ' 人')
      const input = byId<HTMLInputElement>('target-' + role)
      if (input !== document.activeElement && !pop.pending(role)) input.value = String(pop.targets[role])
      const tool = toolFor(role),
        place = cfg.roles[role].building
      const missing = place && !pop.places(role)
      const reason =
        role === 'general'
          ? '最低保留'
          : missing
            ? '需' + defs[place as keyof typeof defs].name
            : need && tool
              ? '缺' + mat[tool].name + ' × ' + need
              : n < pop.targets[role]
                ? '等待人力'
                : n > pop.targets[role]
                  ? '等待交接'
                  : tool
                    ? mat[tool].name
                    : '免工具'
      put('reason-' + role, reason)
      byId('reason-' + role).classList.toggle('warn', !!need || n < pop.targets[role])
    }
    put('eco-total', l.s.residents)
    put('eco-assigned', l.s.residents - counts.general)
    put('eco-idle', idle)
    put('eco-homes', pop.remaining)
    put('eco-short', short)
  }

  private goods(l: Logistics) {
    const a = this.samples[0],
      b = this.samples.at(-1)!
    const rate = (n: number) => (!a || a.tick === b.tick ? '—' : ((1200 * n) / (b.tick - a.tick)).toFixed(1))
    for (const k of materials) {
      const v = l.ledger.balance(k)
      const incoming = l.ports.reduce((n, p) => n + p.incoming(k), 0)
      const reserved = l.ports.reduce((n, p) => n + p.stock[k] - p.free(k), v.reserved)
      const row = [
        v.stored,
        v.ground,
        v.carried,
        v.equipped,
        v.site,
        v.input,
        v.output,
        reserved,
        incoming,
        rate(b.made[k] - a.made[k]),
        rate(b.used[k] - a.used[k]),
      ]
      row.forEach((x, i) => put('flow-' + k + i, x))
      select('flow-' + k, l.shipping.priorities[k])
      const keep = byId<HTMLInputElement>('reserve-' + k)
      const policy = l.shipping.allocation.state
      if (document.activeElement !== keep && !policy.orders.some((o) => o.port === 0 && o.kind === k))
        keep.value = String(policy.reserve[k])
    }
    const yields = l.cultivation!.yields
    const { world } = this.session().map
    let mature = 0
    for (const r of world.resources.values()) {
      if (r.kind === 'tree' && world.tiles[index(world, r)].owner === 1) mature += r.amount
    }
    put(
      'eco-forest',
      '幼樹 ' +
        l.cultivation!.trees.size +
        ' 株　累計成熟 ' +
        yields.grown +
        ' 株　補植成熟 ' +
        rate(b.trees - a.trees) +
        ' 株／分　領內成熟原木 ' +
        mature +
        '　可採原木新增 ' +
        l.ledger.regenerated.log +
        '　已採原木 ' +
        l.ledger.produced.log +
        '　農田 ' +
        l.s.changes.fields.size +
        ' 塊'
    )
  }

  private plants(l: Logistics) {
    const filter = byId<HTMLSelectElement>('industry-filter').value
    const policy = l.shipping.allocation
    if (!policy.state.orders.some((o) => o.port === -1)) select('drain-priority', policy.state.drain)
    const full = [...l.production.plants.values()].filter((p) => l.production.status(p) === '輸出已滿').length
    const blocked = l.stores.filter((s) => s.active && s.available === 0).length
    put('plant-alerts', '滿載工廠 ' + full + '　滿倉 ' + blocked)
    const active = [...l.construction.sites.values()].filter(
      (a) =>
        a.state === 'Completed' &&
        defs[a.building.kind].production &&
        (!filter || category(a.building.kind) === filter)
    )
    const key =
      filter +
      '|' +
      active.map((a) => a.building.id + '-' + l.production.plants.get(a.building.id)?.recipe.id).join(',') +
      '|'
    if (key !== this.roster) {
      this.roster = key
      const list = byId('eco-industries')
      list.innerHTML =
        active
          .map((a) => {
            const { id, kind } = a.building
            if (kind === 'hall') return ''
            const p = l.production.plants.get(id)
            const choices = Object.values(recipes).filter((r) => r.building === kind)
            return `<article><div class="industry-art">${picture(kind)}</div><div class="industry-info"><strong>${defs[kind].name} #${id}</strong>
          <b id="status-${id}"></b><small id="recipe-${id}"></small><small id="output-${id}"></small><small id="eff-${id}"></small></div>
          <div class="industry-orders">${
            p
              ? `
          ${choices.length > 1 ? '<select aria-label="' + (kind === 'armoury' ? '武器' : '工具') + '配方" id="select-' + id + '">' + choices.map((r) => '<option value="' + r.id + '">' + r.name + '</option>').join('') + '</select>' : ''}
          <label>職缺 <select id="slots-${id}">${options(Array.from({ length: p.recipe.maxWorkers + 1 }, (_, n) => String(n)))}</select></label>
          <label>優先 <select id="rank-${id}">${options(['最低', '低', '普通', '高', '最高'], -2)}</select></label>
          ${entries(p.recipe.inputs)
            .map(
              ([k]) =>
                '<label>' +
                mat[k].name +
                '權重 <select id="share-' +
                id +
                '-' +
                k +
                '">' +
                options(['1', '2', '3', '4', '5', '6', '7', '8', '9'], 1) +
                '</select></label>'
            )
            .join('')}
          <button id="stop-${id}"></button>`
              : '<button id="visit-' + id + '">管理據點</button>'
          }</div></article>`
          })
          .join('') ||
        '<div class="eco-empty"><strong>尚無生產建築</strong><p>按 C 建造鋸木廠、農場或其他生產據點，完工後即可管理。</p><button id="eco-build">開啟建造選單</button></div>'
      if (!active.length) byId('eco-build').onclick = () => byId('build').click()
      for (const a of active) {
        const { id } = a.building
        const p = l.production.plants.get(id)
        if (!p) {
          byId('visit-' + id).onclick = () => {
            this.close()
            this.visit(id)
          }
          continue
        }
        for (const [field, command] of [
          ['rank', 'priority'],
          ['select', 'recipe'],
          ['slots', 'slots'],
        ] as const) {
          const input = document.getElementById(field + '-' + id) as HTMLSelectElement | null
          if (input)
            input.onchange = () => {
              l.production.request(id, command, command === 'recipe' ? input.value : Number(input.value))
              input.blur()
              this.queued()
            }
        }
        for (const [k] of entries(p.recipe.inputs)) {
          const share = byId<HTMLSelectElement>('share-' + id + '-' + k)
          share.onchange = () => {
            policy.request(k, p.supply.id, Number(share.value))
            share.blur()
            this.queued()
          }
        }
        byId('stop-' + id).onclick = () => {
          l.production.request(id, 'pause')
          this.queued()
        }
      }
    }
    for (const a of active) {
      const { id, kind } = a.building,
        p = l.production.plants.get(id)
      if (p) {
        const r = p.recipe
        put('status-' + id, l.production.status(p))
        put(
          'recipe-' + id,
          (label(r.inputs) || (r.condition === 'shore' ? '魚群' : '地下水')) +
            ' → ' +
            label(r.outputs) +
            '　' +
            Math.floor((100 * p.progress) / r.work) +
            '%'
        )
        put(
          'output-' + id,
          cfg.roles[r.role].name +
            ' ' +
            a.operators.size +
            '/' +
            p.slots +
            '　投入 ' +
            (label(p.supply.stock) || '空') +
            '　成品 ' +
            (label(p.product.stock) || '空')
        )
        put('stop-' + id, p.paused ? '恢復' : '暫停')
        select('slots-' + id, p.slots)
        select('rank-' + id, p.priority)
        for (const [k] of entries(r.inputs))
          if (!policy.state.orders.some((o) => o.kind === k && o.port === p.supply.id))
            select('share-' + id + '-' + k, policy.value(p.supply, k).weight)
        if (kind === 'smithy' || kind === 'armoury') select('select-' + id, p.switching ?? r.id)
        const natural = r.condition === 'vein' || r.condition === 'shore'
        const extra = natural
          ? '　餘量 ' + l.industry.near(a.building, a.range).reduce((n, d) => n + d.left, 0)
          : kind === 'piggery'
            ? '　幼豬 ' + Number(p.progress > 0) + '／1　成熟 ' + p.product.stock.livestock
            : ''
        put(
          'eff-' + id,
          '利用率 ' +
            ((100 * p.activeTicks) / Math.max(1, l.s.tick - p.started)).toFixed(1) +
            '%　空位 ' +
            p.product.available +
            '／每批需 ' +
            entries(r.outputs).reduce((n, [, units]) => n + units, 0) +
            extra
        )
      } else {
        const role: Profession =
          kind === 'lodge'
            ? 'forester'
            : kind === 'quarry'
              ? 'quarrier'
              : kind === 'farm'
                ? 'farmer'
                : 'planter'
        const count = l.s.workers.filter((w) => w.owner===1&&!w.weapon&&w.profession === role).length
        const n = [...l.s.jobs.all.values()].filter((j) =>
          'baseId' in j.task ? j.task.baseId === id : 'plot' in j.task && j.task.buildingId === id
        ).length
        put(
          'status-' + id,
          !count ? (l.population!.shortage(role) ? '缺工具' : '缺工') : n ? '作業中' : '待命'
        )
        put('recipe-' + id, '半徑 ' + a.range + ' 格　' + cfg.roles[role].name + ' ' + count + ' 人共用')
        put('output-' + id, '目前派工 ' + n + ' 人')
      }
    }
  }

  update(ms: number) {
    const l = this.l
    if (!l?.population) return
    const tick = l.s.tick
    if (tick - this.last >= 20) {
      this.last = tick
      const made = quantities(),
        used = quantities(),
        g = l.ledger
      for (const k of materials) {
        made[k] = g.produced[k] + g.processed[k]
        used[k] = g.consumed[k] + g.built[k] + g.ingredients[k]
      }
      this.samples.push({ tick, made, used, trees: l.cultivation!.yields.grown })
      while (tick - this.samples[0].tick > 1200) this.samples.shift()
    }
    if (this.panel.hidden || (this.elapsed += ms) < 250) return
    this.elapsed = 0
    const speed = this.session().simulation.speed
    put('economy-speed', speed ? speed + '× 運行中' : '暫停中')
    this.people(l)
    if (this.tab === 'goods') this.goods(l)
    if (this.tab === 'survey') this.survey.update(l)
    if (this.tab === 'plants') this.plants(l)
  }
}
