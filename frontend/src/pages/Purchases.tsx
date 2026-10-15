import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Alert, Button, Card, Col, DatePicker, Descriptions, Drawer, Empty, Flex, Form, Input, InputNumber, Modal, Popconfirm,
  Radio, Row, Segmented, Select, Skeleton, Space, Statistic, Table, Tag, Tooltip, Typography, message,
} from 'antd'
import type { TableProps } from 'antd'
import {
  CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined, LinkOutlined, PlusOutlined, ShopOutlined, TrophyOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { api, getErrorMessage } from '../api'
import { currencySymbol, useCategories, useCurrencies, useInvalidateFinance, useMoney } from '../hooks'
import PageHeader from '../components/PageHeader'
import type { Affordability, PlannedPurchase, PlannedPurchaseDetail, Priority, PurchaseStatus } from '../types'

interface PurchaseForm {
  name: string
  estimated_cost: number
  target_price?: number
  target_date?: dayjs.Dayjs
  priority: Priority
  category_id?: number
  notes?: string
}

interface QuoteForm {
  store: string
  price: number
  shipping?: number
  currency: string
  url?: string
  observed_on: dayjs.Dayjs
}

const statusColor: Record<PurchaseStatus, string> = { planned: 'blue', bought: 'green', cancelled: 'default' }
const priorityColor: Record<Priority, string> = { high: 'red', medium: 'gold', low: 'default' }
const verdictAlert = {
  safe: { type: 'success', title: 'Looks affordable' },
  tight: { type: 'warning', title: 'Affordable, but tight' },
  unsafe: { type: 'error', title: 'Not a good time to buy this' },
} as const

/** Price comparison for one item: current price per store, history, and adding quotes. */
function CompareDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const { money, base } = useMoney()
  const invalidate = useInvalidateFinance()
  const { data: currencies = [] } = useCurrencies()
  const [form] = Form.useForm<QuoteForm>()
  const currency = Form.useWatch('currency', form) ?? base

  const { data, isPending, refetch } = useQuery({
    queryKey: ['planned-purchases', id],
    queryFn: async () => (await api.get<PlannedPurchaseDetail>(`/planned-purchases/${id}`)).data,
  })
  const done = () => {
    invalidate()
    refetch()
  }
  const add = useMutation({
    mutationFn: (v: QuoteForm) =>
      api.post(`/planned-purchases/${id}/quotes`, { ...v, url: v.url || undefined, observed_on: v.observed_on.format('YYYY-MM-DD') }),
    onSuccess: () => {
      done()
      form.resetFields()
      form.setFieldsValue({ currency: base, observed_on: dayjs() })
      message.success('Price added')
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })
  const remove = useMutation({
    mutationFn: (quoteId: number) => api.delete(`/planned-purchases/${id}/quotes/${quoteId}`),
    onSuccess: done,
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const best = data?.latest_quotes[0]
  const priceCell = (q: PlannedPurchaseDetail['quotes'][number]) => (
    <div>
      {money(q.base_total)}
      {(q.currency !== base || q.shipping > 0) && (
        <div style={{ fontSize: 12, color: '#8c8c8c' }}>
          {money(q.price, q.currency)}
          {q.shipping > 0 && ` + ${money(q.shipping, q.currency)} shipping`}
        </div>
      )}
    </div>
  )
  const storeCell = (q: PlannedPurchaseDetail['quotes'][number]) => (
    <Space size={4}>
      {q.store}
      {/* URLs are validated server-side to http(s) only; rel prevents tab-nabbing. */}
      {q.url && (
        <a href={q.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Open ${q.store}`}>
          <LinkOutlined />
        </a>
      )}
    </Space>
  )

  const latestColumns: TableProps<PlannedPurchaseDetail['quotes'][number]>['columns'] = [
    {
      title: 'Store',
      key: 'store',
      render: (_, q) => (
        <Space>
          {q.id === best?.id && <TrophyOutlined style={{ color: '#d48806' }} aria-label="Best price" />}
          {storeCell(q)}
        </Space>
      ),
    },
    { title: 'Total', key: 'total', align: 'right', render: (_, q) => priceCell(q) },
    {
      title: 'vs best',
      key: 'diff',
      align: 'right',
      render: (_, q) =>
        q.id === best?.id ? <Tag color="green">Best</Tag> : <Typography.Text type="secondary">+{money(q.base_total - (best?.base_total ?? 0))}</Typography.Text>,
    },
    { title: 'Seen', dataIndex: 'observed_on', width: 100 },
  ]

  return (
    <Drawer open onClose={onClose} size={620} title={data ? `Compare prices · ${data.name}` : 'Compare prices'}>
      {isPending || !data ? (
        <Skeleton active />
      ) : (
        <Flex vertical gap={20}>
          <Flex gap={24} wrap>
            <Statistic title="Your estimate" value={data.estimated_cost} formatter={(v) => money(Number(v))} />
            <Statistic title="Best price" value={best?.base_total ?? 0} formatter={(v) => (best ? money(Number(v)) : '—')} />
            {data.target_price !== null && <Statistic title="Target price" value={data.target_price} formatter={(v) => money(Number(v))} />}
            {best && (
              <Statistic
                title="You'd save"
                value={data.estimated_cost - best.base_total}
                formatter={(v) => money(Number(v))}
                styles={{ content: { color: data.estimated_cost - best.base_total >= 0 ? '#3f8600' : '#cf1322' } }}
              />
            )}
          </Flex>
          {best && data.target_price !== null && best.base_total <= data.target_price && (
            <Alert type="success" showIcon title={`${best.store} is at or below your target price.`} />
          )}

          <div>
            <Typography.Title level={5}>Current price by store</Typography.Title>
            <Table rowKey="id" size="small" pagination={false} dataSource={data.latest_quotes} columns={latestColumns} scroll={{ x: true }}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Add prices from different stores to compare" /> }} />
          </div>

          <Card size="small" title="Add a price">
            <Form
              form={form}
              layout="vertical"
              initialValues={{ currency: base, observed_on: dayjs() }}
              onFinish={(v) => add.mutate(v)}
            >
              <Row gutter={8}>
                <Col xs={24} sm={12}>
                  <Form.Item name="store" label="Store" rules={[{ required: true, whitespace: true, message: 'Enter the store' }]}>
                    <Input maxLength={100} prefix={<ShopOutlined />} />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6}>
                  <Form.Item name="price" label="Price" rules={[{ required: true, message: 'Enter a price' }]}>
                    <InputNumber min={0.01} precision={2} prefix={currencySymbol(currency)} style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6}>
                  <Form.Item name="currency" label="Currency">
                    <Select showSearch options={currencies.map((c) => ({ value: c.code, label: c.code }))} />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6}>
                  <Form.Item name="shipping" label="Shipping">
                    <InputNumber min={0} precision={2} style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6}>
                  <Form.Item name="observed_on" label="Seen on">
                    <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isAfter(dayjs(), 'day')} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="url" label="Link" rules={[{ type: 'url', message: 'Enter a full http(s) link' }]}>
                    <Input maxLength={500} placeholder="https://" />
                  </Form.Item>
                </Col>
              </Row>
              <Button type="primary" htmlType="submit" loading={add.isPending} icon={<PlusOutlined />}>
                Add price
              </Button>
            </Form>
          </Card>

          {data.quotes.length > 0 && (
            <div>
              <Typography.Title level={5}>Price history</Typography.Title>
              <Table
                rowKey="id"
                size="small"
                dataSource={data.quotes}
                pagination={{ pageSize: 8, hideOnSinglePage: true }}
                scroll={{ x: true }}
                columns={[
                  { title: 'Seen', dataIndex: 'observed_on', width: 100 },
                  { title: 'Store', key: 'store', render: (_, q) => storeCell(q) },
                  { title: 'Total', key: 'total', align: 'right', render: (_, q) => priceCell(q) },
                  {
                    key: 'x',
                    width: 40,
                    render: (_, q) => (
                      <Popconfirm title="Delete this price?" onConfirm={() => remove.mutate(q.id)}>
                        <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Delete price" />
                      </Popconfirm>
                    ),
                  },
                ]}
              />
            </div>
          )}
        </Flex>
      )}
    </Drawer>
  )
}

/** Buy flow: choose the price paid, see the forecast-based affordability verdict, then record it. */
function BuyModal({ item, onClose }: { item: PlannedPurchase; onClose: () => void }) {
  const { money, base } = useMoney()
  const invalidate = useInvalidateFinance()
  const [source, setSource] = useState<'best' | 'estimate' | 'custom'>(item.best_quote ? 'best' : 'estimate')
  const [custom, setCustom] = useState<number | null>(item.estimated_cost)
  const [date, setDate] = useState(dayjs())

  const amount = source === 'best' && item.best_quote ? item.best_quote.base_total : source === 'custom' ? (custom ?? 0) : item.estimated_cost
  const dateKey = date.format('YYYY-MM-DD')

  const check = useQuery({
    queryKey: ['analytics', 'affordability', amount, dateKey, item.category_id],
    queryFn: async () =>
      (
        await api.get<Affordability>('/analytics/affordability', {
          params: { amount, date: dateKey, category_id: item.category_id ?? undefined, exclude_purchase_id: item.id },
        })
      ).data,
    enabled: amount > 0,
  })

  const buy = useMutation({
    mutationFn: () =>
      api.post(`/planned-purchases/${item.id}/buy`, {
        date: dateKey,
        ...(source === 'best' && item.best_quote ? { quote_id: item.best_quote.id } : source === 'custom' ? { amount: custom } : {}),
      }),
    onSuccess: () => {
      invalidate()
      message.success('Purchase recorded as an expense')
      onClose()
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const a = check.data
  const verdict = a ? verdictAlert[a.verdict] : null

  return (
    <Modal
      open
      title={`Buy "${item.name}"?`}
      onCancel={onClose}
      onOk={() => buy.mutate()}
      okText={a?.verdict === 'unsafe' ? 'Buy anyway' : 'Record purchase'}
      okButtonProps={{ danger: a?.verdict === 'unsafe', disabled: amount <= 0 }}
      confirmLoading={buy.isPending}
      width={560}
    >
      <Flex vertical gap={14}>
        <Radio.Group value={source} onChange={(e) => setSource(e.target.value)}>
          <Space orientation="vertical">
            {item.best_quote && (
              <Radio value="best">
                Best price: {money(item.best_quote.base_total)} at {item.best_quote.store}
              </Radio>
            )}
            <Radio value="estimate">Estimated cost: {money(item.estimated_cost)}</Radio>
            <Radio value="custom">
              <Space>
                Amount paid
                <InputNumber
                  size="small"
                  min={0.01}
                  precision={2}
                  prefix={currencySymbol(base)}
                  value={custom}
                  onChange={(v) => {
                    setCustom(v)
                    setSource('custom')
                  }}
                />
              </Space>
            </Radio>
          </Space>
        </Radio.Group>
        <Space>
          <Typography.Text>Purchase date</Typography.Text>
          <DatePicker allowClear={false} value={date} onChange={(v) => v && setDate(v)} disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
        </Space>

        {check.isPending ? (
          <Skeleton active paragraph={{ rows: 2 }} />
        ) : a && verdict ? (
          <>
            <Alert
              type={verdict.type}
              showIcon
              title={verdict.title}
              description={
                a.reasons.length ? (
                  <ul style={{ margin: 0, paddingInlineStart: 18 }}>{a.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                ) : (
                  'Your projected balance stays comfortably positive after upcoming bills and goal savings.'
                )
              }
            />
            <Descriptions size="small" column={1} bordered>
              <Descriptions.Item label="Balance now">{money(a.balance_now)}</Descriptions.Item>
              {a.goal_savings > 0 && <Descriptions.Item label="Set aside for goals">{money(a.goal_savings)}</Descriptions.Item>}
              <Descriptions.Item label="Lowest projected balance">
                {money(a.lowest_with.balance)} on {dayjs(a.lowest_with.date).format('D MMM')}
                <Typography.Text type="secondary"> (without it: {money(a.lowest_without.balance)})</Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="Free to spend at that point">
                <Typography.Text type={a.lowest_free_with < 0 ? 'danger' : undefined}>{money(a.lowest_free_with)}</Typography.Text>
              </Descriptions.Item>
              {a.budget && (
                <Descriptions.Item label={`${a.budget.category_name} budget`}>
                  <Typography.Text type={a.budget.exceeds ? 'danger' : undefined}>
                    {money(a.budget.spent_after)} of {money(a.budget.limit)} after purchase
                  </Typography.Text>
                </Descriptions.Item>
              )}
            </Descriptions>
          </>
        ) : null}
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Based on your current balance, recurring bills and income, planned purchases with dates, and your average day-to-day spending.
        </Typography.Text>
      </Flex>
    </Modal>
  )
}

function Purchases() {
  const { money, base } = useMoney()
  const invalidate = useInvalidateFinance()
  const { data: categories = [] } = useCategories()
  const [form] = Form.useForm<PurchaseForm>()
  const [filter, setFilter] = useState<'planned' | 'all'>('planned')
  const [editing, setEditing] = useState<PlannedPurchase | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [comparing, setComparing] = useState<number | null>(null)
  const [buying, setBuying] = useState<PlannedPurchase | null>(null)

  const { data = [], isPending } = useQuery({
    queryKey: ['planned-purchases'],
    queryFn: async () => (await api.get<PlannedPurchase[]>('/planned-purchases')).data,
  })
  const onError = (err: unknown) => message.error(getErrorMessage(err))

  const save = useMutation({
    mutationFn: (v: PurchaseForm) => {
      const payload = {
        ...v,
        target_price: v.target_price ?? null,
        target_date: v.target_date?.format('YYYY-MM-DD') ?? null,
        category_id: v.category_id ?? null,
      }
      return editing ? api.put(`/planned-purchases/${editing.id}`, payload) : api.post('/planned-purchases', payload)
    },
    onSuccess: () => {
      invalidate()
      setFormOpen(false)
    },
    onError,
  })
  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'planned' | 'cancelled' }) => api.patch(`/planned-purchases/${id}`, { status }),
    onSuccess: () => invalidate(),
    onError,
  })
  const remove = useMutation({ mutationFn: (id: number) => api.delete(`/planned-purchases/${id}`), onSuccess: () => invalidate(), onError })

  const openForm = (p: PlannedPurchase | null) => {
    setEditing(p)
    form.setFieldsValue(
      p
        ? {
            name: p.name, estimated_cost: p.estimated_cost, target_price: p.target_price ?? undefined,
            target_date: p.target_date ? dayjs(p.target_date) : undefined, priority: p.priority,
            category_id: p.category_id ?? undefined, notes: p.notes ?? undefined,
          }
        : { name: '', estimated_cost: undefined, target_price: undefined, target_date: undefined, priority: 'medium', category_id: undefined, notes: undefined },
    )
    setFormOpen(true)
  }

  const planned = data.filter((p) => p.status === 'planned')
  const plannedTotal = planned.reduce((s, p) => s + (p.best_quote?.base_total ?? p.estimated_cost), 0)
  const savings = planned.reduce((s, p) => s + Math.max(0, p.potential_savings ?? 0), 0)
  const rows = filter === 'planned' ? planned : data

  const columns: TableProps<PlannedPurchase>['columns'] = [
    {
      title: 'Item',
      dataIndex: 'name',
      render: (v, p) => (
        <div>
          <Space size={4} wrap>
            <Typography.Text strong delete={p.status === 'cancelled'}>{v}</Typography.Text>
            {p.status === 'planned' ? <Tag color={priorityColor[p.priority]}>{p.priority}</Tag> : <Tag color={statusColor[p.status]}>{p.status}</Tag>}
          </Space>
          <div style={{ fontSize: 12, color: '#8c8c8c' }}>
            {[p.category_name, p.target_date && `by ${dayjs(p.target_date).format('D MMM YYYY')}`].filter(Boolean).join(' · ')}
          </div>
        </div>
      ),
    },
    { title: 'Estimate', dataIndex: 'estimated_cost', align: 'right', render: (v) => money(v), responsive: ['sm'] },
    {
      title: 'Best price',
      key: 'best',
      align: 'right',
      render: (_, p) =>
        p.best_quote ? (
          <div>
            <Typography.Text strong>{money(p.best_quote.base_total)}</Typography.Text>
            <div style={{ fontSize: 12, color: '#8c8c8c' }}>
              {p.best_quote.store}
              {p.store_count > 1 && ` · ${p.store_count} stores`}
            </div>
            {p.target_price !== null && p.best_quote.base_total <= p.target_price && p.status === 'planned' && <Tag color="green">Target hit</Tag>}
          </div>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
    {
      title: 'Save',
      dataIndex: 'potential_savings',
      align: 'right',
      responsive: ['md'],
      render: (v: number | null) =>
        v === null ? '—' : <Typography.Text type={v > 0 ? 'success' : v < 0 ? 'danger' : 'secondary'}>{v > 0 ? money(v) : v < 0 ? `+${money(-v)}` : '—'}</Typography.Text>,
    },
    {
      key: 'actions',
      width: 250,
      render: (_, p) => (
        <Space size={0} wrap>
          <Button size="small" icon={<ShopOutlined />} onClick={() => setComparing(p.id)}>
            Compare
          </Button>
          {p.status === 'planned' && (
            <Tooltip title="Buy">
              <Button type="text" icon={<CheckOutlined />} aria-label="Buy" onClick={() => setBuying(p)} />
            </Tooltip>
          )}
          {p.status !== 'bought' && (
            <Tooltip title="Edit">
              <Button type="text" icon={<EditOutlined />} aria-label="Edit" onClick={() => openForm(p)} />
            </Tooltip>
          )}
          {p.status === 'planned' ? (
            <Tooltip title="Cancel">
              <Button type="text" icon={<CloseOutlined />} aria-label="Cancel" onClick={() => setStatus.mutate({ id: p.id, status: 'cancelled' })} />
            </Tooltip>
          ) : p.status === 'cancelled' ? (
            <Button type="link" size="small" onClick={() => setStatus.mutate({ id: p.id, status: 'planned' })}>
              Restore
            </Button>
          ) : null}
          <Popconfirm title="Delete this item?" description={p.status === 'bought' ? 'The recorded expense is kept.' : undefined} onConfirm={() => remove.mutate(p.id)}>
            <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete" />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Shopping planner"
        subtitle="Plan purchases, compare store prices, and check affordability before you buy."
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm(null)}>
            Add item
          </Button>
        }
      />
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={12} md={8}>
          <Card size="small"><Statistic title="Planned items" value={planned.length} /></Card>
        </Col>
        <Col xs={12} md={8}>
          <Card size="small"><Statistic title="Planned total (best prices)" value={plannedTotal} formatter={(v) => money(Number(v))} /></Card>
        </Col>
        <Col xs={24} md={8}>
          <Card size="small">
            <Statistic title="Savings found vs estimates" value={savings} formatter={(v) => money(Number(v))} styles={{ content: { color: savings > 0 ? '#3f8600' : undefined } }} />
          </Card>
        </Col>
      </Row>
      <Card>
        <Segmented
          style={{ marginBottom: 16 }}
          value={filter}
          onChange={(v) => setFilter(v as 'planned' | 'all')}
          options={[
            { label: 'Planned', value: 'planned' },
            { label: 'All', value: 'all' },
          ]}
        />
        <Table
          rowKey="id"
          loading={isPending}
          columns={columns}
          dataSource={rows}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: true }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing planned yet" /> }}
        />
      </Card>

      <Modal
        title={editing ? 'Edit item' : 'Add planned purchase'}
        open={formOpen}
        onCancel={() => setFormOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={save.isPending}
        forceRender
      >
        <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
          <Form.Item name="name" label="Item" rules={[{ required: true, whitespace: true, message: 'Enter a name' }]}>
            <Input maxLength={150} />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="estimated_cost" label="Estimated cost" rules={[{ required: true, message: 'Enter the estimated cost' }]}>
                <InputNumber min={0.01} max={99999999} precision={2} prefix={currencySymbol(base)} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="target_price" label="Alert me below" tooltip="Get notified when a store price reaches this">
                <InputNumber min={0.01} max={99999999} precision={2} prefix={currencySymbol(base)} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="priority" label="Priority">
                <Select options={[{ value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="target_date" label="Buy by" tooltip="Dated items are included in the balance forecast">
                <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="category_id" label="Category">
            <Select allowClear options={categories.filter((c) => c.type === 'expense').map((c) => ({ value: c.id, label: c.name }))} />
          </Form.Item>
          <Form.Item name="notes" label="Notes">
            <Input.TextArea maxLength={500} rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      {comparing !== null && <CompareDrawer id={comparing} onClose={() => setComparing(null)} />}
      {buying && <BuyModal item={buying} onClose={() => setBuying(null)} />}
    </>
  )
}

export default Purchases
