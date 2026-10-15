import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Alert, Card, Col, DatePicker, Empty, Flex, Row, Segmented, Skeleton, Statistic, Switch, Table, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { api } from '../api'
import { useMoney } from '../hooks'
import PageHeader from '../components/PageHeader'
import { CategoryBars, CumulativeChart, ForecastChart, TrendChart } from '../components/charts'
import type { DailySeries, Forecast, Insight, MonthSummary, Overview } from '../types'

const insightType = { warning: 'warning', success: 'success', info: 'info' } as const

function Analytics() {
  const { money } = useMoney()
  const [month, setMonth] = useState(dayjs())
  const [months, setMonths] = useState(12)
  const [catType, setCatType] = useState<'expense' | 'income'>('expense')
  const [days, setDays] = useState(90)
  const [includePlanned, setIncludePlanned] = useState(true)
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const monthKey = month.format('YYYY-MM')

  const overview = useQuery({
    queryKey: ['analytics', 'overview', monthKey],
    queryFn: async () => (await api.get<Overview>('/analytics/overview', { params: { month: monthKey } })).data,
  })
  const trend = useQuery({
    queryKey: ['analytics', 'trend', months, monthKey],
    queryFn: async () => (await api.get<MonthSummary[]>('/analytics/trend', { params: { months, end: monthKey } })).data,
  })
  const daily = useQuery({
    queryKey: ['analytics', 'daily', monthKey],
    queryFn: async () => (await api.get<DailySeries>('/analytics/daily', { params: { month: monthKey } })).data,
  })
  const forecast = useQuery({
    queryKey: ['analytics', 'forecast', days, includePlanned],
    queryFn: async () =>
      (await api.get<Forecast>('/analytics/forecast', { params: { days, include_planned: includePlanned } })).data,
  })
  const insights = useQuery({
    queryKey: ['analytics', 'insights'],
    queryFn: async () => (await api.get<Insight[]>('/analytics/insights')).data,
  })

  const o = overview.data
  const f = forecast.data
  const categories = catType === 'expense' ? o?.expense_categories : o?.income_categories
  // Months before the first transaction would drag the average toward zero.
  const active = (trend.data ?? []).filter((m) => m.income > 0 || m.expense > 0)
  const avgNet = active.length ? active.reduce((s, m) => s + m.net, 0) / active.length : 0

  return (
    <>
      <PageHeader
        title="Analytics"
        extra={<DatePicker picker="month" allowClear={false} value={month} onChange={(v) => v && setMonth(v)} />}
      />
      <Row gutter={[16, 16]}>
        <Col xs={24}>
          <Card title="Smart insights" size="small">
            {insights.isPending ? (
              <Skeleton active />
            ) : (insights.data ?? []).length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Insights appear once you have a few weeks of transactions." />
            ) : (
              <Row gutter={[12, 12]}>
                {insights.data!.map((i) => (
                  <Col xs={24} md={12} key={i.key}>
                    <Alert
                      type={insightType[i.severity]}
                      showIcon
                      title={i.title}
                      description={
                        <>
                          {i.message} {i.link && <Link to={i.link}>Open</Link>}
                        </>
                      }
                      style={{ height: '100%' }}
                    />
                  </Col>
                ))}
              </Row>
            )}
          </Card>
        </Col>

        <Col xs={24}>
          <Card
            title="Income vs expenses"
            extra={
              <Flex gap={8} wrap>
                <Segmented size="small" value={view} onChange={(v) => setView(v as 'chart' | 'table')} options={[{ label: 'Chart', value: 'chart' }, { label: 'Table', value: 'table' }]} />
                <Segmented size="small" value={months} onChange={(v) => setMonths(Number(v))} options={[{ label: '6M', value: 6 }, { label: '12M', value: 12 }, { label: '24M', value: 24 }]} />
              </Flex>
            }
          >
            {trend.isPending ? (
              <Skeleton active />
            ) : view === 'chart' ? (
              <>
                <TrendChart data={trend.data ?? []} />
                <Typography.Text type="secondary">Average monthly net: {money(avgNet)} over {active.length} active month{active.length === 1 ? '' : 's'}</Typography.Text>
              </>
            ) : (
              <Table
                rowKey="month"
                size="small"
                pagination={false}
                scroll={{ x: true }}
                dataSource={[...(trend.data ?? [])].reverse()}
                columns={[
                  { title: 'Month', dataIndex: 'month', render: (m) => dayjs(`${m}-01`).format('MMMM YYYY') },
                  { title: 'Income', dataIndex: 'income', align: 'right', render: (v) => money(v) },
                  { title: 'Expenses', dataIndex: 'expense', align: 'right', render: (v) => money(v) },
                  { title: 'Net', dataIndex: 'net', align: 'right', render: (v) => <Typography.Text type={v < 0 ? 'danger' : undefined}>{money(v)}</Typography.Text> },
                  { title: 'Saving rate', dataIndex: 'savings_rate', align: 'right', render: (v) => (v === null ? '—' : `${v}%`) },
                ]}
              />
            )}
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card
            title={`${catType === 'expense' ? 'Spending' : 'Income'} by category · ${month.format('MMM YYYY')}`}
            extra={<Segmented size="small" value={catType} onChange={(v) => setCatType(v as 'expense' | 'income')} options={[{ label: 'Expenses', value: 'expense' }, { label: 'Income', value: 'income' }]} />}
            style={{ height: '100%' }}
          >
            {overview.isPending ? (
              <Skeleton active />
            ) : (categories ?? []).length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing recorded this month" />
            ) : (
              <CategoryBars data={categories!} />
            )}
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card title="Spending pace vs last month" style={{ height: '100%' }}>
            {daily.isPending || !daily.data ? <Skeleton active /> : <CumulativeChart data={daily.data} />}
            {o && (
              <Flex gap={24} wrap style={{ marginTop: 8 }}>
                <Statistic title="Avg per day" value={o.avg_daily_expense} formatter={(v) => money(Number(v))} />
                <Statistic title="Last month total" value={o.previous.expense} formatter={(v) => money(Number(v))} />
              </Flex>
            )}
          </Card>
        </Col>

        <Col xs={24}>
          <Card
            title="Balance forecast"
            extra={
              <Flex gap={12} wrap align="center">
                <Flex gap={6} align="center">
                  <Switch size="small" checked={includePlanned} onChange={setIncludePlanned} />
                  <Typography.Text>Include planned purchases</Typography.Text>
                </Flex>
                <Segmented size="small" value={days} onChange={(v) => setDays(Number(v))} options={[{ label: '30d', value: 30 }, { label: '90d', value: 90 }, { label: '6M', value: 180 }, { label: '1Y', value: 365 }]} />
              </Flex>
            }
          >
            {forecast.isPending || !f ? (
              <Skeleton active />
            ) : (
              <Row gutter={[24, 16]}>
                <Col xs={24} xl={16}>
                  <ForecastChart data={f} />
                </Col>
                <Col xs={24} xl={8}>
                  <Flex vertical gap={12}>
                    {f.lowest.balance < 0 && (
                      <Alert type="error" showIcon title="Balance projected to go negative" description={`${money(f.lowest.balance)} on ${dayjs(f.lowest.date).format('D MMM YYYY')}. Consider moving a purchase or cutting discretionary spending.`} />
                    )}
                    <Flex gap={24} wrap>
                      <Statistic title="Today" value={f.start_balance} formatter={(v) => money(Number(v))} />
                      <Statistic title={`In ${days} days`} value={f.end_balance} formatter={(v) => money(Number(v))} />
                      <Statistic title="Lowest point" value={f.lowest.balance} formatter={(v) => money(Number(v))} />
                    </Flex>
                    <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                      Includes {money(f.totals.income)} recurring income, {money(f.totals.bills)} bills, {money(f.totals.purchases)} planned purchases, and
                      about {money(f.daily_discretionary)}/day of everyday spending (your 90-day average). Irregular income isn't assumed.
                    </Typography.Text>
                  </Flex>
                </Col>
                {f.events.length > 0 && (
                  <Col xs={24}>
                    <Table
                      rowKey={(e) => `${e.date}-${e.name}-${e.amount}`}
                      size="small"
                      pagination={{ pageSize: 8, hideOnSinglePage: true }}
                      dataSource={f.events}
                      scroll={{ x: true }}
                      columns={[
                        { title: 'Date', dataIndex: 'date', width: 120, render: (d) => dayjs(d).format('D MMM YYYY') },
                        { title: 'Scheduled', dataIndex: 'name' },
                        { title: 'Kind', dataIndex: 'kind', render: (k) => <Tag>{k}</Tag> },
                        { title: 'Amount', dataIndex: 'amount', align: 'right', render: (v: number) => <Typography.Text type={v > 0 ? 'success' : undefined}>{v > 0 ? '+' : '−'}{money(Math.abs(v))}</Typography.Text> },
                      ]}
                    />
                  </Col>
                )}
              </Row>
            )}
          </Card>
        </Col>
      </Row>
    </>
  )
}

export default Analytics
