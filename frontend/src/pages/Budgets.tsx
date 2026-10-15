import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Alert, Button, Card, Col, DatePicker, Empty, Flex, Form, InputNumber, Modal, Popconfirm, Progress, Row, Select, Slider,
  Space, Statistic, Typography, message,
} from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { api, getErrorMessage } from '../api'
import { currencySymbol, useCategories, useInvalidateFinance, useMoney } from '../hooks'
import PageHeader from '../components/PageHeader'
import StatusTag from '../components/StatusTag'
import { budgetStrokeColor } from '../theme'
import type { Budget, BudgetList } from '../types'

interface FormValues {
  category_id: number | 'overall'
  amount: number
  alert_threshold: number
}

function Budgets() {
  const { money, base } = useMoney()
  const invalidate = useInvalidateFinance()
  const { data: categories = [] } = useCategories()
  const [form] = Form.useForm<FormValues>()
  const [month, setMonth] = useState(dayjs())
  const [editing, setEditing] = useState<Budget | null>(null)
  const [open, setOpen] = useState(false)
  const monthKey = month.format('YYYY-MM')

  const { data, isPending } = useQuery({
    queryKey: ['budgets', monthKey],
    queryFn: async () => (await api.get<BudgetList>('/budgets', { params: { month: monthKey } })).data,
  })
  const budgets = data?.budgets ?? []
  const overall = budgets.find((b) => b.category_id === null)

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const payload = { category_id: v.category_id === 'overall' ? null : v.category_id, amount: v.amount, alert_threshold: v.alert_threshold }
      return editing ? api.put(`/budgets/${editing.id}`, payload) : api.post('/budgets', payload)
    },
    onSuccess: () => {
      invalidate()
      message.success('Budget saved')
      setOpen(false)
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/budgets/${id}`),
    onSuccess: () => invalidate(),
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const openForm = (b: Budget | null) => {
    setEditing(b)
    form.setFieldsValue(
      b
        ? { category_id: b.category_id ?? 'overall', amount: b.amount, alert_threshold: b.alert_threshold }
        : { category_id: undefined, amount: undefined, alert_threshold: 80 },
    )
    setOpen(true)
  }

  const used = new Set(budgets.filter((b) => b.id !== editing?.id).map((b) => b.category_id ?? 'overall'))
  const categoryOptions = [
    { value: 'overall' as const, label: 'Overall (all expenses)', disabled: used.has('overall') },
    ...categories
      .filter((c) => c.type === 'expense')
      .map((c) => ({ value: c.id, label: c.name, disabled: used.has(c.id) })),
  ]
  const isCurrent = monthKey === dayjs().format('YYYY-MM')

  return (
    <>
      <PageHeader
        title="Monthly budgets"
        subtitle="Limits apply every month. You'll be notified when spending crosses each alert threshold."
        extra={
          <>
            <DatePicker picker="month" allowClear={false} value={month} onChange={(v) => v && setMonth(v)} />
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm(null)}>
              Add budget
            </Button>
          </>
        }
      />

      {budgets.length > 0 && (
        <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Over budget" value={data?.summary.exceeded ?? 0} />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Near limit" value={data?.summary.warning ?? 0} />
            </Card>
          </Col>
          <Col xs={24} md={12}>
            <Card size="small">
              <Statistic title="Allocated to categories" value={data?.summary.allocated ?? 0} formatter={(v) => money(Number(v))} />
              {overall && (data?.summary.allocated ?? 0) > overall.amount && (
                <Typography.Text type="warning">Category budgets add up to more than your overall limit.</Typography.Text>
              )}
            </Card>
          </Col>
        </Row>
      )}

      {!isPending && budgets.length === 0 ? (
        <Card>
          <Empty description="No budgets yet. Start with an overall monthly limit, then add categories you want to watch.">
            <Button type="primary" onClick={() => openForm(null)}>
              Create your first budget
            </Button>
          </Empty>
        </Card>
      ) : (
        <Row gutter={[16, 16]}>
          {budgets.map((b) => {
            const overPace = b.projected !== null && b.projected > b.amount && b.state !== 'exceeded'
            return (
              <Col xs={24} md={12} xl={8} key={b.id}>
                <Card
                  loading={isPending}
                  title={b.category_name ?? 'Overall'}
                  extra={
                    <Space size={0}>
                      <Button type="text" icon={<EditOutlined />} aria-label="Edit" onClick={() => openForm(b)} />
                      <Popconfirm title="Delete this budget?" onConfirm={() => remove.mutate(b.id)}>
                        <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete" />
                      </Popconfirm>
                    </Space>
                  }
                >
                  <Flex justify="space-between" align="baseline">
                    <Typography.Title level={4} style={{ margin: 0 }}>
                      {money(b.spent)}
                    </Typography.Title>
                    <Typography.Text type="secondary">of {money(b.amount)}</Typography.Text>
                  </Flex>
                  <Progress percent={Math.min(100, b.percent)} showInfo={false} strokeColor={budgetStrokeColor[b.state]} />
                  <Flex justify="space-between" align="center" wrap gap={4}>
                    <StatusTag state={b.state} />
                    <Typography.Text type={b.remaining < 0 ? 'danger' : 'secondary'}>
                      {b.remaining < 0 ? `${money(-b.remaining)} over` : `${money(b.remaining)} left`} · {b.percent}%
                    </Typography.Text>
                  </Flex>
                  {isCurrent && b.projected !== null && (
                    <Typography.Paragraph type={overPace ? 'warning' : 'secondary'} style={{ margin: '8px 0 0', fontSize: 13 }}>
                      Projected month-end: {money(b.projected)}
                      {overPace && ' — slow down to stay within budget'}
                    </Typography.Paragraph>
                  )}
                </Card>
              </Col>
            )
          })}
        </Row>
      )}

      <Modal
        title={editing ? 'Edit budget' : 'Add budget'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={save.isPending}
        forceRender
      >
        <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
          <Form.Item name="category_id" label="Applies to" rules={[{ required: true, message: 'Choose what this budget covers' }]}>
            <Select options={categoryOptions} showSearch optionFilterProp="label" placeholder="Overall or a category" />
          </Form.Item>
          <Form.Item name="amount" label="Monthly limit" rules={[{ required: true, message: 'Enter a limit' }]}>
            <InputNumber min={0.01} max={99999999} precision={2} prefix={currencySymbol(base)} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="alert_threshold" label="Warn me at (% of limit)">
            <Slider min={50} max={100} step={5} marks={{ 50: '50%', 80: '80%', 100: '100%' }} />
          </Form.Item>
          {categories.filter((c) => c.type === 'expense').length === 0 && (
            <Alert type="info" showIcon title="Create expense categories to budget them individually." />
          )}
        </Form>
      </Modal>
    </>
  )
}

export default Budgets
