import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Col, DatePicker, Empty, Flex, Progress, Row, Skeleton, Statistic, Table, Tag, Typography } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { api } from '../api'
import { useMoney } from '../hooks'
import PageHeader from '../components/PageHeader'
import TransactionFormModal from '../components/TransactionFormModal'
import StatusTag from '../components/StatusTag'
import { budgetStrokeColor } from '../theme'
import { CategoryBars, ForecastChart } from '../components/charts'
import type { BudgetList, Forecast, Insight, Overview, RecurringList, TransactionPage } from '../types'

const insightType = { warning: 'warning', success: 'success', info: 'info' } as const

/** Month-over-month change; for expenses, going down is the good direction. */
function Change({ value, goodWhenDown = false }: { value: number | null; goodWhenDown?: boolean }) {
  if (value === null) return <Typography.Text type="secondary">No data last month</Typography.Text>
  const up = value > 0
  const good = goodWhenDown ? !up : up
  return (
    <Typography.Text type={value === 0 ? 'secondary' : good ? 'success' : 'danger'}>
      {up ? <ArrowUpOutlined /> : <ArrowDownOutlined />} {Math.abs(value)}% vs last month
    </Typography.Text>
  )
}

function Dashboard() {
  const { money } = useMoney()
  const [month, setMonth] = useState(dayjs())
  const [modalOpen, setModalOpen] = useState(false)
  const monthKey = month.format('YYYY-MM')
  const isCurrent = monthKey === dayjs().format('YYYY-MM')

  const overview = useQuery({
    queryKey: ['analytics', 'overview', monthKey],
    queryFn: async () => (await api.get<Overview>('/analytics/overview', { params: { month: monthKey } })).data,
  })
  const forecast = useQuery({
    queryKey: ['analytics', 'forecast', 60],
    queryFn: async () => (await api.get<Forecast>('/analytics/forecast', { params: { days: 60 } })).data,
  })
  const budgets = useQuery({
    queryKey: ['budgets', monthKey],
    queryFn: async () => (await api.get<BudgetList>('/budgets', { params: { month: monthKey } })).data,
  })
  const bills = useQuery({
    queryKey: ['recurring'],
    queryFn: async () => (await api.get<RecurringList>('/recurring-bills')).data,
  })
  const insights = useQuery({
    queryKey: ['analytics', 'insights'],
    queryFn: async () => (await api.get<Insight[]>('/analytics/insights')).data,
  })
  const recent = useQuery({
    queryKey: ['transactions', 'recent'],
    queryFn: async () => (await api.get<TransactionPage>('/transactions', { params: { pageSize: 6 } })).data,
  })

  const o = overview.data
  const f = forecast.data
  const upcoming = (bills.data?.items ?? [])
    .filter((b) => b.active && dayjs(b.next_due_date).diff(dayjs(), 'day') <= 14)
    .slice(0, 5)

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={isCurrent ? 'This month at a glance' : month.format('MMMM YYYY')}
        extra={
          <>
            <DatePicker picker="month" allowClear={false} value={month} onChange={(v) => v && setMonth(v)} />
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
              Add transaction
            </Button>
          </>
        }
      />

      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} xl={6}>
          <Card loading={overview.isPending}>
            <Statistic title="Income" value={o?.income ?? 0} formatter={(v) => money(Number(v))} />
            <Change value={o?.change.income ?? null} />
          </Card>
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <Card loading={overview.isPending}>
            <Statistic title="Expenses" value={o?.expense ?? 0} formatter={(v) => money(Number(v))} />
            <Change value={o?.change.expense ?? null} goodWhenDown />
          </Card>
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <Card loading={overview.isPending}>
            <Statistic
              title="Net this month"
              value={o?.net ?? 0}
              formatter={(v) => money(Number(v))}
              styles={{ content: { color: (o?.net ?? 0) >= 0 ? '#3f8600' : '#cf1322' } }}
            />
            <Typography.Text type="secondary">
              {o?.savings_rate != null ? `Saving rate ${o.savings_rate}%` : 'No income recorded'}
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <Card loading={forecast.isPending}>
            <Statistic title="Free to spend" value={(f?.start_balance ?? 0) - (f?.goal_savings ?? 0)} formatter={(v) => money(Number(v))} />
            <Typography.Text type="secondary">
              Balance {money(f?.start_balance ?? 0)}
              {(f?.goal_savings ?? 0) > 0 && ` − ${money(f!.goal_savings)} in goals`}
            </Typography.Text>
          </Card>
        </Col>

        {(insights.data ?? []).length > 0 && (
          <Col xs={24}>
            <Card title="Smart insights" extra={<Link to="/analytics">See all</Link>} size="small">
              <Flex vertical gap={8}>
                {insights.data!.slice(0, 3).map((i) => (
                  <Alert key={i.key} type={insightType[i.severity]} showIcon title={i.title} description={i.message} />
                ))}
              </Flex>
            </Card>
          </Col>
        )}

        <Col xs={24} lg={16}>
          <Card
            title="Balance forecast · next 60 days"
            extra={<Link to="/analytics">Details</Link>}
          >
            {forecast.isPending ? (
              <Skeleton active />
            ) : f ? (
              <>
                <ForecastChart data={f} height={240} />
                {f.lowest.balance < 0 ? (
                  <Alert
                    type="error"
                    showIcon
                    title={`Projected to go negative: ${money(f.lowest.balance)} on ${dayjs(f.lowest.date).format('D MMM')}`}
                  />
                ) : (
                  <Typography.Text type="secondary">
                    Lowest point {money(f.lowest.balance)} on {dayjs(f.lowest.date).format('D MMM')} · in 60 days{' '}
                    {money(f.end_balance)}
                  </Typography.Text>
                )}
              </>
            ) : null}
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Card title="Upcoming bills" extra={<Link to="/recurring">Manage</Link>} style={{ height: '100%' }}>
            {upcoming.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing due in the next 2 weeks" />
            ) : (
              <Flex vertical gap={12}>
                {upcoming.map((b) => {
                  const days = dayjs(b.next_due_date).startOf('day').diff(dayjs().startOf('day'), 'day')
                  return (
                    <Flex key={b.id} justify="space-between" align="center">
                      <div>
                        <Typography.Text strong>{b.name}</Typography.Text>
                        <div>
                          <Typography.Text type={days < 0 ? 'danger' : 'secondary'} style={{ fontSize: 13 }}>
                            {days < 0 ? `Overdue ${-days}d` : days === 0 ? 'Due today' : `In ${days} day${days === 1 ? '' : 's'}`}
                            {b.auto_pay && ' · auto'}
                          </Typography.Text>
                        </div>
                      </div>
                      <Typography.Text type={b.type === 'income' ? 'success' : undefined}>
                        {b.type === 'income' ? '+' : ''}
                        {money(b.amount, b.currency)}
                      </Typography.Text>
                    </Flex>
                  )
                })}
              </Flex>
            )}
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card title="Budgets" extra={<Link to="/budgets">Manage</Link>} style={{ height: '100%' }}>
            {(budgets.data?.budgets ?? []).length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<Link to="/budgets">Set a monthly budget</Link>} />
            ) : (
              <Flex vertical gap={10}>
                {budgets.data!.budgets.slice(0, 6).map((b) => (
                  <div key={b.id}>
                    <Flex justify="space-between" wrap gap={4}>
                      <Typography.Text>{b.category_name ?? 'Overall'}</Typography.Text>
                      <span>
                        <Typography.Text type="secondary">
                          {money(b.spent)} / {money(b.amount)}{' '}
                        </Typography.Text>
                        {b.state !== 'ok' && <StatusTag state={b.state} />}
                      </span>
                    </Flex>
                    <Progress percent={Math.min(100, b.percent)} showInfo={false} strokeColor={budgetStrokeColor[b.state]} size="small" />
                  </div>
                ))}
              </Flex>
            )}
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card title="Spending by category" style={{ height: '100%' }}>
            {(o?.expense_categories ?? []).length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No expenses this month" />
            ) : (
              <CategoryBars data={o!.expense_categories} />
            )}
          </Card>
        </Col>

        <Col xs={24}>
          <Card title="Recent transactions" extra={<Link to="/transactions">View all</Link>}>
            <Table
              rowKey="id"
              size="small"
              loading={recent.isPending}
              dataSource={recent.data?.items}
              pagination={false}
              scroll={{ x: true }}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No transactions yet" /> }}
              columns={[
                { title: 'Date', dataIndex: 'date', width: 110 },
                { title: 'Description', dataIndex: 'description', render: (v) => v ?? '—' },
                { title: 'Category', dataIndex: 'category_name', render: (v) => (v ? <Tag>{v}</Tag> : '—') },
                {
                  title: 'Amount',
                  dataIndex: 'amount',
                  align: 'right',
                  render: (_, t) => (
                    <Typography.Text type={t.type === 'income' ? 'success' : undefined}>
                      {t.type === 'income' ? '+' : '−'}
                      {money(t.amount, t.currency)}
                    </Typography.Text>
                  ),
                },
              ]}
            />
          </Card>
        </Col>
      </Row>

      <TransactionFormModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  )
}

export default Dashboard
