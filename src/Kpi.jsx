import React, { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ExpandablePanel as Panel } from './Extras.jsx'
import { psaFetch } from './psaData.js'
import './kpi.css'

/* ------------------------------------------------------------------ */
/* Status rules (green / yellow / red) taken from the project's        */
/* Metrics section (Capstone Progress Report, Activity 03).            */
/* ------------------------------------------------------------------ */
const higherIsBetter = (green, yellow) => (v) => (v >= green ? 'green' : v >= yellow ? 'yellow' : 'red')
const lowerIsBetter = (green, yellow) => (v) => (v < green ? 'green' : v <= yellow ? 'yellow' : 'red')

// Real GRDP growth within +/-0.25 percentage points of NCR counts as "matching" NCR.
const NCR_TOLERANCE = 0.25

export const RULES = {
  growth: { level: higherIsBetter(6, 4), labels: { green: 'Target met', yellow: 'Moderate', red: 'Slowdown' } },
  drag: { level: lowerIsBetter(2.5, 4), labels: { green: 'Stable prices', yellow: 'Moderate inflation', red: 'High inflation drag' } },
  ratio: { level: higherIsBetter(0.7, 0.5), labels: { green: 'Growth led by volume', yellow: 'Balanced', red: 'Inflation-driven' } },
  hfce: { level: higherIsBetter(5.5, 3.5), labels: { green: 'Resilient', yellow: 'Vulnerable', red: 'Contractionary' } },
  deflator: { level: lowerIsBetter(3, 5), labels: { green: 'Low burden', yellow: 'Moderate stress', red: 'High pressure' } },
  gcf: { level: higherIsBetter(8, 4), labels: { green: 'High investment', yellow: 'Moderate', red: 'Stagnant' } },
  gva: { level: higherIsBetter(6.5, 4), labels: { green: 'Outperformer', yellow: 'Average', red: 'Underperformer' } },
  alpha: { level: higherIsBetter(1.5, 0), labels: { green: 'Net real driver', yellow: 'Neutral', red: 'Lagging real growth' } },
  ncr: { level: (v) => (v > NCR_TOLERANCE ? 'green' : v >= -NCR_TOLERANCE ? 'yellow' : 'red'), labels: { green: 'Outperforming NCR', yellow: 'Matching NCR', red: 'Lagging NCR' } },
  pcgrowth: { level: (v) => (v >= 5 ? 'green' : 'gray'), labels: { green: 'Meets 5% target', gray: 'Below 5% target' } },
  accel: { level: higherIsBetter(1, 0), labels: { green: 'Emerging hub', yellow: 'On track', red: 'Diverging' } },
  share: { level: (v) => (v > 0 ? 'green' : 'gray'), labels: { green: 'Increasing share', gray: 'Not increasing' } },
  invest: { level: higherIsBetter(25, 20), labels: { green: 'Healthy', yellow: 'Sufficient', red: 'Low investment' } },
}

export function Status({ kind, value }) {
  const rule = RULES[kind]
  const n = Number(value)
  if (!rule || value === null || value === undefined || !Number.isFinite(n)) return null
  const level = rule.level(n)
  return <span className={`kpi-status ${level}`} title="Status based on the project's KPI thresholds">{rule.labels[level]}</span>
}

/* ------------------------------------------------------------------ */
/* Data loading                                                        */
/* ------------------------------------------------------------------ */
const cache = {}
function loadGroup(group) {
  if (!cache[group]) {
    cache[group] = psaFetch(group).then((r) => {
      if (!r.ok) throw new Error(`Unable to load ${group} data`)
      return r.json()
    })
    cache[group].catch(() => { delete cache[group] })
  }
  return cache[group]
}

function useGroups(groups) {
  const [state, setState] = useState({ data: null, error: '' })
  const key = groups.join(',')
  useEffect(() => {
    let live = true
    Promise.all(groups.map(loadGroup))
      .then((list) => { if (live) setState({ data: Object.fromEntries(groups.map((g, i) => [g, list[i]])), error: '' }) })
      .catch((e) => { if (live) setState({ data: null, error: e.message || 'Unable to load data' }) })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}

/* ------------------------------------------------------------------ */
/* Calculations                                                        */
/* ------------------------------------------------------------------ */
const pct = (now, before) => (Number.isFinite(now) && Number.isFinite(before) && before !== 0 ? (now / before - 1) * 100 : null)
const num = (v, d = 1) => (Number.isFinite(v) ? new Intl.NumberFormat('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v) : 'n/a')
const prev = (y) => String(Number(y) - 1)

// PSNA quarterly flows -> annual totals (only years that have all four quarters).
function annualFromQuarters(table, item) {
  const byYear = {}
  for (const r of table?.rows || []) {
    if (r.item !== item || !Number.isFinite(r.value)) continue
    const y = String(r.period).slice(0, 4)
    ;(byYear[y] || (byYear[y] = [])).push(r.value)
  }
  const out = {}
  for (const [y, v] of Object.entries(byYear)) if (v.length === 4) out[y] = v.reduce((a, b) => a + b, 0)
  return out
}

function annualSeries(table, item) {
  const out = {}
  for (const r of table?.rows || []) if (r.item === item && Number.isFinite(r.value)) out[String(r.period)] = r.value
  return out
}

function buildGap(national) {
  const t = (id) => (national || []).find((x) => x.id === id)
  const cur = annualFromQuarters(t('Summary-1.1'), 'Gross Domestic Product')
  const con = annualFromQuarters(t('Summary-1.2'), 'Gross Domestic Product')
  const gcf = annualFromQuarters(t('Summary-1.1'), '03. Gross capital formation')
  const gcfK = annualFromQuarters(t('Summary-1.2'), '03. Gross capital formation')
  return Object.keys(cur).filter((y) => con[y]).sort().map((y) => {
    const p = prev(y)
    const nominal = cur[p] ? pct(cur[y], cur[p]) : null
    const real = con[p] ? pct(con[y], con[p]) : null
    return {
      year: y,
      ipin: (cur[y] / con[y]) * 100,
      nominal,
      real,
      drag: nominal != null && real != null ? nominal - real : null,
      ratio: nominal != null && real != null && nominal > 0 ? real / nominal : null,
      gcfGrowth: gcfK[p] ? pct(gcfK[y], gcfK[p]) : null,
      invest: cur[y] ? (gcf[y] / cur[y]) * 100 : null,
    }
  })
}

function buildHousehold(household, gap) {
  const t = (id) => (household || []).find((x) => x.id === id)
  const item = 'Household Final Consumption Expenditure'
  const cur = annualSeries(t('household-0'), item)
  const con = annualSeries(t('household-1'), item)
  const gapBy = Object.fromEntries(gap.map((g) => [g.year, g]))
  return Object.keys(cur).filter((y) => con[y]).sort().map((y) => {
    const p = prev(y)
    const hasPrev = cur[p] && con[p]
    return {
      year: y,
      hfce: hasPrev ? pct(con[y], con[p]) : null,
      deflator: hasPrev ? pct(cur[y] / con[y], cur[p] / con[p]) : null,
      gdpReal: gapBy[y]?.real ?? null,
      gcfGrowth: gapBy[y]?.gcfGrowth ?? null,
      invest: gapBy[y]?.invest ?? null,
    }
  })
}

const SHORT_NAMES = [
  ['Food and non-alcoholic', 'Food & non-alcoholic drinks'],
  ['Alcoholic beverages', 'Alcohol & tobacco'],
  ['Clothing and footwear', 'Clothing & footwear'],
  ['Housing, water', 'Housing, water & fuels'],
  ['Furnishings', 'Furnishings & household'],
  ['Health', 'Health'],
  ['Transport', 'Transport'],
  ['Information and communication', 'Information & communication'],
  ['Recreation', 'Recreation, sport & culture'],
  ['Education', 'Education services'],
  ['Restaurants', 'Restaurants & accommodation'],
  ['Financial', 'Financial services'],
  ['Personal care', 'Personal care & misc.'],
]
const shortName = (n) => (SHORT_NAMES.find(([k]) => n.startsWith(k)) || [null, n.length > 28 ? n.slice(0, 27) + '…' : n])[1]

const SECTORS = [
  { key: 'Agriculture, forestry, and fishing', label: 'Agriculture', color: '#0d9488' },
  { key: 'Industry', label: 'Industry', color: '#f59e0b' },
  { key: 'Services', label: 'Services', color: '#2563eb' },
]

function buildSectors(national) {
  const t = (id) => (national || []).find((x) => x.id === id)
  const con = t('Summary-2.2')
  const cur = t('Summary-2.1')
  if (!con || !cur) return { years: [], rows: [], subs: [] }
  const gdpK = annualFromQuarters(con, 'Gross Domestic Product')
  const gdpC = annualFromQuarters(cur, 'Gross Domestic Product')
  const years = Object.keys(gdpK).filter((y) => gdpC[y]).sort()
  const sectors = SECTORS.map((sec) => ({ ...sec, k: annualFromQuarters(con, sec.key) }))
  const deflator = {}
  years.forEach((y) => { const p = prev(y); if (gdpK[p] && gdpC[p]) deflator[y] = pct(gdpC[y] / gdpK[y], gdpC[p] / gdpK[p]) })

  const rows = years.map((y) => {
    const p = prev(y)
    const r = { year: y, gdp: gdpK[p] ? pct(gdpK[y], gdpK[p]) : null, deflator: deflator[y] ?? null }
    sectors.forEach((sec) => {
      r[`g_${sec.label}`] = sec.k[p] ? pct(sec.k[y], sec.k[p]) : null
      r[`c_${sec.label}`] = sec.k[p] && gdpK[p] ? ((sec.k[y] - sec.k[p]) / gdpK[p]) * 100 : null
      r[`s_${sec.label}`] = (sec.k[y] / gdpK[y]) * 100
    })
    return r
  })

  // Sub-industries = numbered rows listed under "Industry" or "Services"
  const order = []
  const seen = new Set()
  for (const r of con.rows) if (!seen.has(r.item)) { seen.add(r.item); order.push(r.item) }
  let group = ''
  const subs = []
  for (const item of order) {
    if (item === 'Industry') group = 'Industry'
    else if (item === 'Services') group = 'Services'
    else if (item === 'Gross Domestic Product') group = ''
    else if (group && /^\d{2}\./.test(item)) {
      const k = annualFromQuarters(con, item)
      const byYear = {}
      years.forEach((y) => {
        const p = prev(y)
        const real = k[p] ? pct(k[y], k[p]) : null
        byYear[y] = { real, alpha: real != null && deflator[y] != null ? real - deflator[y] : null }
      })
      subs.push({ item, name: item.replace(/^\d{2}\.\s*/, ''), group, byYear })
    }
  }
  return { years, rows, subs, deflator }
}

const titleCase = (s) => { const t = s.toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1) }
function buildCpi(cpi) {
  const byGroup = {}
  for (const r of cpi?.[0]?.rows || []) {
    if (!String(r.item).startsWith('PHILIPPINES | ') || !Number.isFinite(r.value)) continue
    const name = titleCase(String(r.item).split(' | ')[1].replace(/^\d+\s*-\s*/, ''))
    ;(byGroup[name] || (byGroup[name] = {}))[String(r.period)] = r.value
  }
  return byGroup
}

/* ------------------------------------------------------------------ */
/* Shared presentation bits                                            */
/* ------------------------------------------------------------------ */
const tip = { contentStyle: { borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }, cursor: { fill: '#f1f5f9' } }
const axisTick = { fill: 'var(--chart-text,#64748b)', fontSize: 11 }
const palette = { blue: '#2563eb', teal: '#0d9488', amber: '#f59e0b', red: '#dc2626' }

function KpiCard({ label, value, note, kind, raw }) {
  const rule = RULES[kind]
  const level = rule && Number.isFinite(raw) ? rule.level(raw) : ''
  return (
    <div className={`kpi-card ${level}`}>
      <span className="kpi-label">{label}</span>
      <strong className="kpi-value">{value}</strong>
      <small className="kpi-note">{note}</small>
      {kind && <Status kind={kind} value={raw} />}
    </div>
  )
}

function Legend3() {
  return (
    <p className="kpi-legend">
      <span className="kpi-status green">On track</span>
      <span className="kpi-status yellow">Moderate / watch</span>
      <span className="kpi-status red">Lagging / risk</span>
      <em>Status colours use the thresholds defined in the project's KPI table.</em>
    </p>
  )
}

function Loading({ title, error }) {
  return (
    <div className="panel-grid">
      <Panel title={title} subtitle={error ? 'Data unavailable' : 'Loading'} wide>
        <div className="empty-chart">{error || 'Loading published PSA national accounts…'}</div>
      </Panel>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Objective 1: real vs. nominal growth gap (PSA, pesos)               */
/* ------------------------------------------------------------------ */
export function RealNominalGap() {
  const { data, error } = useGroups(['national'])
  const rows = useMemo(() => (data ? buildGap(data.national) : []), [data])
  if (!data || !rows.length) return <Loading title="Real vs. nominal growth gap" error={error || (data ? 'No PSA national accounts data found.' : '')} />

  const last = rows[rows.length - 1]
  const chart = rows.filter((r) => Number(r.year) >= 2010).map((r) => ({
    year: r.year,
    nominal: r.nominal == null ? null : Number(r.nominal.toFixed(2)),
    real: r.real == null ? null : Number(r.real.toFixed(2)),
    ipin: Number(r.ipin.toFixed(1)),
  }))

  return (
    <section className="kpi-block">
      <h2 className="kpi-heading">Real vs. nominal growth gap <span>Philippine Statistics Authority · pesos · {last.year}</span></h2>
      <div className="kpi-grid">
        <KpiCard label="Nominal GDP growth" value={`${num(last.nominal)}%`} note="Reference metric · current prices" />
        <KpiCard label="Real GDP growth" value={`${num(last.real)}%`} note="Constant 2018 prices" kind="growth" raw={last.real} />
        <KpiCard label="Implicit Price Index (IPIN)" value={num(last.ipin)} note="Base 2018 = 100" />
        <KpiCard label="Inflation drag" value={`${num(last.drag)} pts`} note="Nominal − real growth" kind="drag" raw={last.drag} />
        <KpiCard label="Real-to-nominal ratio" value={num(last.ratio, 2)} note="Real ÷ nominal growth" kind="ratio" raw={last.ratio} />
      </div>
      <Legend3 />
      <div className="panel-grid">
        <Panel title="Nominal vs. real growth and the price index" subtitle="Annual growth (%, left axis) and Implicit Price Index (right axis)" wide>
          <div className="chart-wrap" style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ top: 12, right: 8, bottom: 4, left: -8 }}>
                <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--chart-grid,#e8edf4)" />
                <XAxis dataKey="year" axisLine={false} tickLine={false} tick={axisTick} />
                <YAxis yAxisId="g" axisLine={false} tickLine={false} tick={axisTick} width={44} unit="%" />
                <YAxis yAxisId="i" orientation="right" axisLine={false} tickLine={false} tick={axisTick} width={44} domain={[70, 130]} ticks={[70, 80, 90, 100, 110, 120, 130]} allowDataOverflow />
                <Tooltip {...tip} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                <Bar yAxisId="g" dataKey="nominal" name="Nominal growth (%)" fill={palette.blue} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                <Bar yAxisId="g" dataKey="real" name="Real growth (%)" fill={palette.teal} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                <Line yAxisId="i" dataKey="ipin" name="IPIN (2018 = 100)" stroke={palette.amber} strokeWidth={3} dot={{ r: 3 }} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
      <p className="kpi-method">
        Method: annual values add the four quarters of the PSA national accounts at current prices and at constant 2018 prices (Tables 1.1 and 1.2).
        IPIN = current ÷ constant × 100. Inflation drag = nominal growth − real growth, in percentage points. Because both series are in pesos, exchange-rate
        movements do not distort the gap the way they would in US-dollar data. The ratio is not shown when nominal growth is zero or negative (for example 2020).
      </p>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Objective 4: household spending and investment resilience           */
/* ------------------------------------------------------------------ */
export function HouseholdResilience() {
  const { data, error } = useGroups(['national', 'household', 'cpi'])
  const gap = useMemo(() => (data ? buildGap(data.national) : []), [data])
  const hh = useMemo(() => (data ? buildHousehold(data.household, gap) : []), [data, gap])
  const cpi = useMemo(() => (data ? buildCpi(data.cpi) : {}), [data])
  const cpiYears = useMemo(() => {
    const first = Object.values(cpi)[0] || {}
    return Object.keys(first).filter((y) => first[prev(y)] != null).sort()
  }, [cpi])
  const [year, setYear] = useState('')
  const picked = year || cpiYears[cpiYears.length - 1] || ''

  if (!data || !hh.length) return <Loading title="Household spending and investment resilience" error={error || (data ? 'No household spending data found.' : '')} />

  const last = [...hh].reverse().find((r) => r.hfce != null) || hh[hh.length - 1]
  const trend = hh.filter((r) => Number(r.year) >= 2010).map((r) => ({
    year: r.year,
    hfce: r.hfce == null ? null : Number(r.hfce.toFixed(2)),
    gdp: r.gdpReal == null ? null : Number(r.gdpReal.toFixed(2)),
  }))

  const burden = Object.entries(cpi)
    .map(([name, s]) => ({ name, change: s[picked] != null && s[prev(picked)] != null ? pct(s[picked], s[prev(picked)]) : null }))
    .filter((d) => d.change != null)
    .sort((a, b) => b.change - a.change)
    .map((d) => ({ ...d, change: Number(d.change.toFixed(2)) }))
  const watch = ['Food and non-alcoholic beverages', 'Housing, water, electricity, gas, and other fuels', 'Transport']
    .map((n) => burden.find((b) => b.name === n)).filter(Boolean)

  return (
    <section className="kpi-block">
      <h2 className="kpi-heading">Household spending and investment resilience <span>Philippine Statistics Authority · pesos · {last.year}</span></h2>
      <div className="kpi-grid">
        <KpiCard label="Real household consumption growth" value={`${num(last.hfce)}%`} note="Constant 2018 prices" kind="hfce" raw={last.hfce} />
        <KpiCard label="Implied household deflator growth" value={`${num(last.deflator)}%`} note="Current ÷ constant consumption" kind="deflator" raw={last.deflator} />
        <KpiCard label="Gross capital formation growth" value={`${num(last.gcfGrowth)}%`} note="Constant 2018 prices" kind="gcf" raw={last.gcfGrowth} />
        <KpiCard label="Investment-to-GDP ratio" value={`${num(last.invest)}%`} note="Capital formation ÷ GDP, current prices" kind="invest" raw={last.invest} />
      </div>
      <Legend3 />
      <div className="panel-grid">
        <Panel title="Is household spending keeping pace with output?" subtitle="Real household consumption growth vs. real GDP growth (%)">
          <div className="chart-wrap" style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trend} margin={{ top: 12, right: 8, bottom: 4, left: -8 }}>
                <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--chart-grid,#e8edf4)" />
                <XAxis dataKey="year" axisLine={false} tickLine={false} tick={axisTick} />
                <YAxis axisLine={false} tickLine={false} tick={axisTick} width={44} unit="%" />
                <Tooltip {...tip} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                <ReferenceLine y={0} stroke="#94a3b8" />
                <Line dataKey="hfce" name="Real household consumption" stroke={palette.blue} strokeWidth={3} dot={false} isAnimationActive={false} />
                <Line dataKey="gdp" name="Real GDP" stroke={palette.teal} strokeWidth={3} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Price pressure by spending category" subtitle={`Annual change in average CPI, ${picked} vs. ${prev(picked)} (%). Red = above 6%`}>
          <div className="kpi-controls">
            <label>Year{' '}
              <select value={picked} onChange={(e) => setYear(e.target.value)}>
                {cpiYears.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          </div>
          <div className="chart-wrap" style={{ height: 380 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={burden} layout="vertical" margin={{ top: 4, right: 44, bottom: 4, left: 6 }}>
                <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke="var(--chart-grid,#e8edf4)" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={axisTick} unit="%" />
                <YAxis type="category" dataKey="name" width={178} axisLine={false} tickLine={false} tick={axisTick} tickFormatter={shortName} interval={0} />
                <Tooltip {...tip} formatter={(v) => `${v}%`} />
                <ReferenceLine x={6} stroke={palette.red} strokeDasharray="4 4" />
                <Bar dataKey="change" name="CPI change (%)" radius={[0, 4, 4, 0]} maxBarSize={16} isAnimationActive={false}>
                  {burden.map((d) => <Cell key={d.name} fill={d.change > 6 ? palette.red : palette.teal} />)}
                  <LabelList dataKey="change" position="right" formatter={(v) => `${v}%`} style={{ fill: 'var(--chart-text,#64748b)', fontSize: 11, fontWeight: 700 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {!!watch.length && (
            <p className="kpi-method">
              Food, housing and transport in {picked}: {watch.map((w) => `${w.name.split(',')[0].split(' and ')[0]} ${num(w.change)}%`).join(' · ')}.
            </p>
          )}
        </Panel>
      </div>
      <p className="kpi-method">
        Method: real consumption growth uses household final consumption at constant 2018 prices. The implied household deflator is current ÷ constant consumption, shown as
        annual growth. Investment ratio and capital formation growth come from the PSA national accounts (annual totals of four quarters). CPI categories use the PSA 2018 = 100
        commodity-group index (annual average).
      </p>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Objective 2: sectoral drivers of real output                        */
/* ------------------------------------------------------------------ */
export function SectoralDrivers() {
  const { data, error } = useGroups(['national'])
  const sec = useMemo(() => (data ? buildSectors(data.national) : { years: [], rows: [], subs: [] }), [data])
  const [year, setYear] = useState('')
  if (!data || !sec.rows.length) return <Loading title="Sectoral drivers of real output" error={error || (data ? 'No PSA industry data found.' : '')} />

  const last = sec.rows[sec.rows.length - 1]
  const picked = year || last.year
  const window = sec.years.filter((y) => Number(y) >= 2015)
  const trend = sec.rows.filter((r) => Number(r.year) >= 2010)
  const round = (v) => (v == null ? null : Number(v.toFixed(2)))

  const contribData = trend.map((r) => ({ year: r.year, gdp: round(r.gdp), ...Object.fromEntries(SECTORS.map((x) => [x.label, round(r[`c_${x.label}`])])) }))
  const shareData = sec.rows.map((r) => Object.fromEntries([['year', r.year], ...SECTORS.map((x) => [x.label, round(r[`s_${x.label}`])])]))

  const table = sec.subs
    .map((s) => {
      const cell = s.byYear[picked] || {}
      const above = window.filter((y) => (s.byYear[y]?.alpha ?? -1) > 0).length
      return { ...s, real: cell.real, alpha: cell.alpha, above }
    })
    .filter((s) => s.real != null)
    .sort((a, b) => b.alpha - a.alpha)
  const inflation = sec.deflator?.[picked]

  return (
    <section className="kpi-block">
      <h2 className="kpi-heading">Sectoral drivers of real output <span>Philippine Statistics Authority · constant 2018 prices · {last.year}</span></h2>
      <div className="kpi-grid">
        {SECTORS.map((x) => (
          <KpiCard
            key={x.label}
            label={`${x.label} GVA growth`}
            value={`${num(last[`g_${x.label}`])}%`}
            note={`${num(last[`s_${x.label}`])}% of real GDP · adds ${num(last[`c_${x.label}`], 2)} pts`}
            kind="gva"
            raw={last[`g_${x.label}`]}
          />
        ))}
      </div>
      <Legend3 />
      <div className="panel-grid">
        <Panel title="What drove real GDP growth" subtitle="Contribution to real GDP growth by sector (percentage points)">
          <div className="chart-wrap" style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={contribData} margin={{ top: 12, right: 8, bottom: 4, left: -8 }}>
                <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--chart-grid,#e8edf4)" />
                <XAxis dataKey="year" axisLine={false} tickLine={false} tick={axisTick} />
                <YAxis axisLine={false} tickLine={false} tick={axisTick} width={44} />
                <Tooltip {...tip} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                <ReferenceLine y={0} stroke="#94a3b8" />
                {SECTORS.map((x) => <Bar key={x.label} dataKey={x.label} stackId="c" fill={x.color} maxBarSize={28} isAnimationActive={false} />)}
                <Line dataKey="gdp" name="Real GDP growth (%)" stroke="#0f172a" strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Structure of the economy" subtitle="Share of real GDP by sector (%)">
          <div className="chart-wrap" style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={shareData} margin={{ top: 12, right: 8, bottom: 4, left: -8 }}>
                <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--chart-grid,#e8edf4)" />
                <XAxis dataKey="year" axisLine={false} tickLine={false} tick={axisTick} interval={3} />
                <YAxis axisLine={false} tickLine={false} tick={axisTick} width={44} unit="%" domain={[0, 80]} />
                <Tooltip {...tip} formatter={(v) => `${v}%`} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                {SECTORS.map((x) => <Line key={x.label} dataKey={x.label} stroke={x.color} strokeWidth={3} dot={false} isAnimationActive={false} />)}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
      <div className="panel-grid">
        <Panel title="Which sub-industries beat inflation?" subtitle={`Real growth minus GDP deflator growth (${num(inflation)}% in ${picked}). "Years above" counts ${window[0]}–${window[window.length - 1]}`} wide>
          <div className="kpi-controls">
            <label>Year{' '}
              <select value={picked} onChange={(e) => setYear(e.target.value)}>
                {sec.years.filter((y) => Number(y) >= 2005).map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          </div>
          <div className="kpi-table-wrap">
            <table className="kpi-table">
              <thead>
                <tr><th>Sub-industry</th><th>Group</th><th className="r">Real growth</th><th className="r">Alpha vs. inflation</th><th>Status</th><th className="r">Years above inflation</th></tr>
              </thead>
              <tbody>
                {table.map((r) => (
                  <tr key={r.item}>
                    <td>{r.name}</td>
                    <td>{r.group}</td>
                    <td className="r">{num(r.real)}%</td>
                    <td className="r">{r.alpha >= 0 ? '+' : ''}{num(r.alpha)} pts</td>
                    <td><Status kind="alpha" value={r.alpha} /></td>
                    <td className="r">{r.above} of {window.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
      <p className="kpi-method">
        Method: sector and sub-industry values are annual totals of the four PSA quarters at constant 2018 prices (Table 2.2). Contribution = change in sector value added ÷ previous-year real GDP × 100,
        so the three sectors add up to real GDP growth. Share = sector value added ÷ real GDP. Alpha = real growth − GDP deflator growth (current ÷ constant GDP), a national price-inflation measure from the same accounts.
        PSA does not publish IT-BPO on its own; Information and communication and Professional and business services are the closest published lines.
      </p>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Objective 3: regional growth disparities (GRDP)                     */
/* ------------------------------------------------------------------ */
const NCR = 'National Capital Region'
const PH = 'Philippines'
const REGION_LABELS = { 'National Capital Region': 'NCR', 'Cordillera Administrative Region': 'CAR', 'Negros Island Region': 'NIR', 'Bangsamoro Autonomous Region in Muslim Mindanao': 'BARMM' }
const regionLabel = (n) => REGION_LABELS[n] || n

function regionTable(tables, id) {
  const out = {}
  for (const r of (tables || []).find((x) => x.id === id)?.rows || []) (out[r.item] || (out[r.item] = {}))[String(r.period)] = r.value
  return out
}

function buildRegional(regional) {
  const growth = regionTable(regional, 'GRDP-1.4')
  const level = regionTable(regional, 'GRDP-1.2')
  const pcGrowth = regionTable(regional, 'Capita-2.4')
  const pcLevel = regionTable(regional, 'Capita-2.2')
  const regions = Object.keys(growth).filter((k) => k !== PH)
  const years = Object.keys(growth[PH] || {}).sort()
  const shareYears = Object.keys(level[PH] || {}).sort()
  const share = shareYears.map((y) => ({ year: y, share: level[NCR]?.[y] && level[PH][y] ? (1 - level[NCR][y] / level[PH][y]) * 100 : null }))

  const forYear = (y) => {
    const p = prev(y)
    const ncrGrowth = growth[NCR]?.[y]
    const phChange = Number.isFinite(pcGrowth[PH]?.[y]) && Number.isFinite(pcGrowth[PH]?.[p]) ? pcGrowth[PH][y] - pcGrowth[PH][p] : null
    const rows = regions.map((name) => {
      const g = growth[name]?.[y]
      const own = pcGrowth[name]?.[y]
      const before = pcGrowth[name]?.[p]
      const change = Number.isFinite(own) && Number.isFinite(before) ? own - before : null
      return {
        name,
        growth: g,
        vsNcr: Number.isFinite(g) && Number.isFinite(ncrGrowth) ? g - ncrGrowth : null,
        pcLevel: pcLevel[name]?.[y],
        pcGrowth: own,
        accel: change != null && phChange != null ? change - phChange : null, // acceleration relative to the national trend
      }
    })
    const national = { growth: growth[PH]?.[y], pcLevel: pcLevel[PH]?.[y], pcGrowth: pcGrowth[PH]?.[y] }
    return { rows, national, ncrGrowth }
  }
  return { years, share, forYear }
}

export function RegionalDisparities() {
  const { data, error } = useGroups(['regional'])
  const model = useMemo(() => (data ? buildRegional(data.regional) : null), [data])
  const [year, setYear] = useState('')
  if (!model || !model.years.length) return <Loading title="Regional growth disparities" error={error || (data ? 'No regional GRDP data found.' : '')} />

  const years = model.years.filter((y) => Number(y) >= 2020)
  const picked = year || years[years.length - 1]
  const { rows, national, ncrGrowth } = model.forYear(picked)
  const others = rows.filter((r) => r.name !== NCR && Number.isFinite(r.growth))
  const level = (r) => RULES.ncr.level(r.vsNcr)
  const counts = { green: others.filter((r) => level(r) === 'green').length, yellow: others.filter((r) => level(r) === 'yellow').length, red: others.filter((r) => level(r) === 'red').length }
  const best = [...others].sort((a, b) => b.growth - a.growth)[0]
  const hubs = others.filter((r) => r.accel != null && r.accel > 1)
  const share = model.share.filter((s) => s.share != null)
  const shareChange = share.length > 1 ? share[share.length - 1].share - share[0].share : null
  const fmtSigned = (v, d = 2, unit = ' pts') => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${num(v, d)}${unit}` : 'n/a')
  const colors = { green: '#16a34a', yellow: '#d97706', red: '#dc2626' }

  const barData = [...rows].filter((r) => Number.isFinite(r.growth)).sort((a, b) => b.growth - a.growth)
    .map((r) => ({ name: r.name, label: regionLabel(r.name), growth: Number(r.growth.toFixed(2)), fill: r.name === NCR ? '#64748b' : colors[level(r)] }))
  const shareData = share.map((s) => ({ year: s.year, share: Number(s.share.toFixed(2)) }))
  const table = [...rows].filter((r) => Number.isFinite(r.growth)).sort((a, b) => b.growth - a.growth)

  return (
    <section className="kpi-block">
      <h2 className="kpi-heading">Regional growth disparities <span>Philippine Statistics Authority · real GRDP, constant 2018 prices · {picked}</span></h2>
      <div className="kpi-controls kpi-controls-top">
        <label>Year{' '}
          <select value={picked} onChange={(e) => setYear(e.target.value)}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </div>
      <div className="kpi-grid">
        <KpiCard label="Regions growing faster than NCR" value={`${counts.green} of ${others.length}`} note={`NCR grew ${num(ncrGrowth)}% · ${counts.yellow} match, ${counts.red} lag`} />
        <KpiCard label="Fastest-growing region outside NCR" value={best ? regionLabel(best.name) : 'n/a'} note={best ? `${num(best.growth)}% real GRDP growth` : ''} kind="ncr" raw={best?.vsNcr} />
        <KpiCard label="Emerging hubs" value={String(hubs.length)} note="Per-capita growth accelerating vs. the national trend" />
        <KpiCard label="Non-NCR share of real GDP" value={share.length ? `${num(share[share.length - 1].share)}%` : 'n/a'} note={share.length > 1 ? `${fmtSigned(shareChange)} since ${share[0].year}` : ''} kind="share" raw={shareChange} />
      </div>
      <Legend3 />
      <div className="panel-grid">
        <Panel title="Real GRDP growth by region" subtitle={`Growth in ${picked} (%). Green = faster than NCR, yellow = matching (±${NCR_TOLERANCE} pts), red = slower`}>
          <div className="chart-wrap" style={{ height: 460 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData} layout="vertical" margin={{ top: 4, right: 44, bottom: 4, left: 6 }}>
                <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke="var(--chart-grid,#e8edf4)" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={axisTick} unit="%" />
                <YAxis type="category" dataKey="label" width={150} axisLine={false} tickLine={false} tick={axisTick} interval={0} />
                <Tooltip {...tip} formatter={(v) => `${v}%`} labelFormatter={(_, p) => p?.[0]?.payload?.name} />
                {Number.isFinite(ncrGrowth) && <ReferenceLine x={ncrGrowth} stroke="#64748b" strokeDasharray="4 4" />}
                <Bar dataKey="growth" name="Real GRDP growth (%)" radius={[0, 4, 4, 0]} maxBarSize={16} isAnimationActive={false}>
                  {barData.map((d) => <Cell key={d.name} fill={d.fill} />)}
                  <LabelList dataKey="growth" position="right" formatter={(v) => `${v}%`} style={{ fill: 'var(--chart-text,#64748b)', fontSize: 11, fontWeight: 700 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Is growth spreading beyond NCR?" subtitle="Share of national real GDP produced outside Metro Manila (%)">
          <div className="chart-wrap" style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={shareData} margin={{ top: 12, right: 12, bottom: 4, left: -8 }}>
                <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--chart-grid,#e8edf4)" />
                <XAxis dataKey="year" axisLine={false} tickLine={false} tick={axisTick} />
                <YAxis axisLine={false} tickLine={false} tick={axisTick} width={48} unit="%" domain={[(min) => Math.floor(min - 0.5), (max) => Math.ceil(max + 0.5)]} />
                <Tooltip {...tip} formatter={(v) => `${v}%`} />
                <Line dataKey="share" name="Non-NCR share" stroke={palette.teal} strokeWidth={3} dot={{ r: 4 }} isAnimationActive={false}>
                  <LabelList dataKey="share" position="top" formatter={(v) => `${v}%`} style={{ fill: 'var(--chart-text,#64748b)', fontSize: 10 }} />
                </Line>
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="kpi-method">A rising line means the rest of the country is growing faster than Metro Manila. The axis is zoomed in, so small changes look larger than they are.</p>
        </Panel>
      </div>
      <div className="panel-grid">
        <Panel title="Regional scorecard" subtitle={`All regions, ${picked}. Sorted by real GRDP growth`} wide>
          <div className="kpi-table-wrap">
            <table className="kpi-table">
              <thead>
                <tr>
                  <th>Region</th><th className="r">Real GRDP growth</th><th className="r">vs. NCR</th><th>Status</th>
                  <th className="r">Real per capita GRDP</th><th className="r">Per capita growth</th><th className="r">Acceleration index</th>
                </tr>
              </thead>
              <tbody>
                {table.map((r) => (
                  <tr key={r.name} className={r.name === NCR ? 'kpi-row-ref' : ''}>
                    <td>{r.name === NCR ? 'National Capital Region (benchmark)' : r.name}</td>
                    <td className="r">{num(r.growth)}%</td>
                    <td className="r">{r.name === NCR ? '—' : fmtSigned(r.vsNcr)}</td>
                    <td>{r.name === NCR ? null : <Status kind="ncr" value={r.vsNcr} />}</td>
                    <td className="r">₱{num(r.pcLevel, 0)}</td>
                    <td className="r">{num(r.pcGrowth)}% <Status kind="pcgrowth" value={r.pcGrowth} /></td>
                    <td className="r">{r.name === NCR || r.accel == null ? '—' : <>{fmtSigned(r.accel)} <Status kind="accel" value={r.accel} /></>}</td>
                  </tr>
                ))}
                <tr className="kpi-row-ref">
                  <td>Philippines</td>
                  <td className="r">{num(national.growth)}%</td><td className="r">—</td><td />
                  <td className="r">₱{num(national.pcLevel, 0)}</td>
                  <td className="r">{num(national.pcGrowth)}%</td><td className="r">—</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
      <p className="kpi-method">
        Method: real GRDP growth and per-capita figures come from the PSA Gross Regional Domestic Product tables at constant 2018 prices (Tables 1.2, 1.4, 2.2 and 2.4). A region "matches" NCR when its growth is within ±{NCR_TOLERANCE} percentage points of NCR's.
        The acceleration index is the change in a region's real per-capita growth from the previous year minus the same change nationally (percentage points), so a high value means the region is pulling ahead of the national trend.
        The non-NCR share is one minus NCR's share of the national total. NCR = National Capital Region, CAR = Cordillera Administrative Region, NIR = Negros Island Region, BARMM = Bangsamoro Autonomous Region in Muslim Mindanao.
      </p>
    </section>
  )
}

export { buildGap, buildHousehold, buildCpi, buildSectors, buildRegional }
