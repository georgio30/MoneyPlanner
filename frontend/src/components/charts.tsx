import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'
import dayjs from 'dayjs'
import { useMoney } from '../hooks'
import { SERIES } from '../theme'
import type { CategoryTotal, DailySeries, Forecast, MonthSummary } from '../types'

const AXIS = { stroke: '#d9d9d6', tick: { fill: '#52514e', fontSize: 12 } }
const GRID = '#efefec'

/** Compact axis labels: 1.2k, 35k, 1.4M. */
function compact(n: number) {
  return Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}

const tooltipStyle = {
  contentStyle: { borderRadius: 8, border: '1px solid #e5e5e2', boxShadow: '0 4px 14px rgba(0,0,0,.08)' },
  labelStyle: { color: '#0b0b0b', fontWeight: 600 },
  itemStyle: { color: '#0b0b0b' },
}

export function TrendChart({ data, height = 280 }: { data: MonthSummary[]; height?: number }) {
  const { money } = useMoney()
  const rows = data.map((m) => ({ ...m, label: dayjs(`${m.month}-01`).format('MMM YY') }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} barGap={2} barCategoryGap="28%" margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" {...AXIS} tickLine={false} />
        <YAxis {...AXIS} tickLine={false} axisLine={false} tickFormatter={compact} width={48} />
        <Tooltip {...tooltipStyle} cursor={{ fill: 'rgba(0,0,0,0.04)' }} formatter={(v) => money(Number(v))} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 13, color: '#52514e' }} />
        <Bar dataKey="income" name="Income" fill={SERIES.income} radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="expense" name="Expenses" fill={SERIES.expense} radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Ranked magnitudes: one hue, horizontal bars, labels on the axis. */
export function CategoryBars({ data, height }: { data: CategoryTotal[]; height?: number }) {
  const { money } = useMoney()
  const top = data.slice(0, 8)
  const rest = data.slice(8)
  const rows = rest.length
    ? [...top, { name: `Other (${rest.length})`, total: rest.reduce((s, c) => s + c.total, 0), percent: rest.reduce((s, c) => s + c.percent, 0) }]
    : top
  return (
    <ResponsiveContainer width="100%" height={height ?? Math.max(120, rows.length * 36 + 16)}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap={6}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" {...AXIS} axisLine={false} tickLine={false} width={110} />
        <Tooltip
          {...tooltipStyle}
          cursor={{ fill: 'rgba(0,0,0,0.04)' }}
          formatter={(v, _n, item) => [`${money(Number(v))} (${(item.payload as CategoryTotal).percent}%)`, 'Total']}
        />
        <Bar dataKey="total" name="Total" fill={SERIES.primary} radius={[0, 4, 4, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export function CumulativeChart({ data, height = 260 }: { data: DailySeries; height?: number }) {
  const { money } = useMoney()
  const cur = dayjs(`${data.month}-01`).format('MMMM')
  const prev = dayjs(`${data.previous_month}-01`).format('MMMM')
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="day" {...AXIS} tickLine={false} ticks={[1, 5, 10, 15, 20, 25, 30]} />
        <YAxis {...AXIS} tickLine={false} axisLine={false} tickFormatter={compact} width={48} />
        <Tooltip {...tooltipStyle} labelFormatter={(d) => `Day ${d}`} formatter={(v) => money(Number(v))} />
        <Legend iconType="plainline" wrapperStyle={{ fontSize: 13, color: '#52514e' }} />
        <Line type="monotone" dataKey="previous" name={prev} stroke={SERIES.baseline} strokeWidth={2} strokeDasharray="4 4" dot={false} activeDot={{ r: 4 }} />
        <Line type="monotone" dataKey="current" name={cur} stroke={SERIES.primary} strokeWidth={2} dot={false} activeDot={{ r: 5 }} connectNulls={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}

export function ForecastChart({ data, height = 280 }: { data: Forecast; height?: number }) {
  const { money } = useMoney()
  const eventsByDate = new Map<string, string[]>()
  for (const e of data.events) {
    eventsByDate.set(e.date, [...(eventsByDate.get(e.date) ?? []), `${e.name} ${e.amount > 0 ? '+' : '−'}${money(Math.abs(e.amount))}`])
  }
  const goesNegative = data.lowest.balance < 0
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="forecastFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={SERIES.primary} stopOpacity={0.18} />
            <stop offset="100%" stopColor={SERIES.primary} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="date" {...AXIS} tickLine={false} minTickGap={40} tickFormatter={(d) => dayjs(d).format('D MMM')} />
        <YAxis {...AXIS} tickLine={false} axisLine={false} tickFormatter={compact} width={48} />
        <Tooltip
          {...tooltipStyle}
          labelFormatter={(d) => {
            const ev = eventsByDate.get(String(d))
            return `${dayjs(String(d)).format('ddd D MMM YYYY')}${ev ? `\n${ev.join(', ')}` : ''}`
          }}
          formatter={(v) => [money(Number(v)), 'Projected balance']}
          wrapperStyle={{ whiteSpace: 'pre-line', maxWidth: 280 }}
        />
        {(goesNegative || data.start_balance < data.monthly_outflow) && <ReferenceLine y={0} stroke="#d03b3b" strokeDasharray="3 3" />}
        {data.goal_savings > 0 && (
          <ReferenceLine
            y={data.goal_savings}
            stroke="#52514e"
            strokeDasharray="4 4"
            label={{ value: 'Set aside for goals', position: 'insideTopRight', fill: '#52514e', fontSize: 11 }}
          />
        )}
        <Area type="monotone" dataKey="balance" name="Projected balance" stroke={SERIES.primary} strokeWidth={2} fill="url(#forecastFill)" activeDot={{ r: 5 }} />
      </AreaChart>
    </ResponsiveContainer>
  )
}
