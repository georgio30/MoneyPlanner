import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Button, Card, Col, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Radio, Row, Select, Space, Statistic, Switch,
  Table, Tag, Tooltip, Typography, message,
} from 'antd'
import type { TableProps } from 'antd'
import { CheckOutlined, DeleteOutlined, EditOutlined, FastForwardOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { api, getErrorMessage } from '../api'
import { currencySymbol, useCategories, useCurrencies, useInvalidateFinance, useMoney } from '../hooks'
import PageHeader from '../components/PageHeader'
import type { Frequency, RecurringBill, RecurringList, TxType } from '../types'

interface FormValues {
  name: string
  type: TxType
  amount: number
  currency: string
  category_id?: number
  frequency: Frequency
  next_due_date: dayjs.Dayjs
  auto_pay: boolean
  reminder_days: number
  active: boolean
}

const frequencyLabel: Record<Frequency, string> = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' }

function dueLabel(date: string) {
  const days = dayjs(date).startOf('day').diff(dayjs().startOf('day'), 'day')
  if (days < 0) return <Typography.Text type="danger">Overdue {-days}d</Typography.Text>
  if (days === 0) return <Typography.Text type="warning">Today</Typography.Text>
  return <Typography.Text type="secondary">in {days}d</Typography.Text>
}

function Recurring() {
  const { money, base } = useMoney()
  const invalidate = useInvalidateFinance()
  const { data: categories = [] } = useCategories()
  const { data: currencies = [] } = useCurrencies()
  const [form] = Form.useForm<FormValues>()
  const [editing, setEditing] = useState<RecurringBill | null>(null)
  const [open, setOpen] = useState(false)
  const [paying, setPaying] = useState<RecurringBill | null>(null)
  const [payAmount, setPayAmount] = useState<number | null>(null)
  const type = Form.useWatch('type', form) ?? 'expense'
  const currency = Form.useWatch('currency', form) ?? base

  const { data, isPending } = useQuery({
    queryKey: ['recurring'],
    queryFn: async () => (await api.get<RecurringList>('/recurring-bills')).data,
  })

  const onError = (err: unknown) => message.error(getErrorMessage(err))

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const payload = { ...v, category_id: v.category_id ?? null, next_due_date: v.next_due_date.format('YYYY-MM-DD') }
      return editing ? api.put(`/recurring-bills/${editing.id}`, payload) : api.post('/recurring-bills', payload)
    },
    onSuccess: () => {
      invalidate()
      message.success('Saved')
      setOpen(false)
    },
    onError,
  })
  const pay = useMutation({
    mutationFn: ({ bill, amount }: { bill: RecurringBill; amount: number | null }) =>
      api.post(`/recurring-bills/${bill.id}/pay`, { expected_due: bill.next_due_date, amount: amount ?? undefined }),
    onSuccess: () => {
      invalidate()
      message.success('Payment recorded')
      setPaying(null)
    },
    onError,
  })
  const skip = useMutation({
    mutationFn: (bill: RecurringBill) => api.post(`/recurring-bills/${bill.id}/skip`, { expected_due: bill.next_due_date }),
    onSuccess: () => invalidate(),
    onError,
  })
  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/recurring-bills/${id}`),
    onSuccess: () => invalidate(),
    onError,
  })

  const openForm = (b: RecurringBill | null) => {
    setEditing(b)
    form.setFieldsValue(
      b
        ? { ...b, category_id: b.category_id ?? undefined, next_due_date: dayjs(b.next_due_date) }
        : {
            name: '', type: 'expense', amount: undefined, currency: base, category_id: undefined, frequency: 'monthly',
            next_due_date: dayjs(), auto_pay: false, reminder_days: 3, active: true,
          },
    )
    setOpen(true)
  }

  const columns: TableProps<RecurringBill>['columns'] = [
    {
      title: 'Name',
      dataIndex: 'name',
      render: (v, b) => (
        <Space size={4} wrap>
          <Typography.Text strong={b.active} type={b.active ? undefined : 'secondary'}>{v}</Typography.Text>
          {b.type === 'income' && <Tag color="blue">Income</Tag>}
          {b.auto_pay && <Tag>Auto</Tag>}
          {!b.active && <Tag>Paused</Tag>}
        </Space>
      ),
    },
    { title: 'Category', dataIndex: 'category_name', render: (v) => v ?? '—', responsive: ['md'] },
    { title: 'Every', dataIndex: 'frequency', render: (f: Frequency) => frequencyLabel[f], responsive: ['sm'] },
    {
      title: 'Next due',
      dataIndex: 'next_due_date',
      render: (d, b) => (
        <div>
          {dayjs(d).format('D MMM YYYY')}
          <div style={{ fontSize: 12 }}>{b.active && dueLabel(d)}</div>
        </div>
      ),
    },
    {
      title: 'Amount',
      dataIndex: 'amount',
      align: 'right',
      render: (v, b) => (
        <Typography.Text type={b.type === 'income' ? 'success' : undefined}>
          {b.type === 'income' ? '+' : ''}
          {money(v, b.currency)}
        </Typography.Text>
      ),
    },
    {
      key: 'actions',
      width: 168,
      render: (_, b) => (
        <Space size={0}>
          <Tooltip title={b.type === 'income' ? 'Record as received' : 'Record payment'}>
            <Button
              type="text"
              icon={<CheckOutlined />}
              aria-label="Record payment"
              disabled={!b.active}
              onClick={() => {
                setPaying(b)
                setPayAmount(b.amount)
              }}
            />
          </Tooltip>
          <Popconfirm title="Skip this occurrence?" description="No transaction will be recorded." onConfirm={() => skip.mutate(b)}>
            <Tooltip title="Skip this occurrence">
              <Button type="text" icon={<FastForwardOutlined />} aria-label="Skip" disabled={!b.active} />
            </Tooltip>
          </Popconfirm>
          <Button type="text" icon={<EditOutlined />} aria-label="Edit" onClick={() => openForm(b)} />
          <Popconfirm title="Delete this recurring item?" description="Past transactions are kept." onConfirm={() => remove.mutate(b.id)}>
            <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete" />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Recurring bills & income"
        subtitle="Subscriptions, rent, salary… get reminders and power the balance forecast."
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm(null)}>
            Add recurring
          </Button>
        }
      />
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic title="Monthly bills" value={data?.monthly.expense ?? 0} formatter={(v) => money(Number(v))} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic title="Monthly recurring income" value={data?.monthly.income ?? 0} formatter={(v) => money(Number(v))} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic
              title="Left after fixed costs"
              value={data?.monthly.net ?? 0}
              formatter={(v) => money(Number(v))}
              styles={{ content: { color: (data?.monthly.net ?? 0) >= 0 ? '#3f8600' : '#cf1322' } }}
            />
          </Card>
        </Col>
      </Row>
      <Card>
        <Table rowKey="id" loading={isPending} columns={columns} dataSource={data?.items} pagination={false} scroll={{ x: true }} />
      </Card>

      <Modal
        title={paying ? `Record "${paying.name}"` : ''}
        open={!!paying}
        onCancel={() => setPaying(null)}
        onOk={() => paying && pay.mutate({ bill: paying, amount: payAmount })}
        okText="Record"
        confirmLoading={pay.isPending}
      >
        {paying && (
          <>
            <Typography.Paragraph>
              Records a {paying.type} dated {dayjs(paying.next_due_date).format('D MMM YYYY')} and moves the next due date forward.
            </Typography.Paragraph>
            <Typography.Text>Amount (change it for variable bills like utilities)</Typography.Text>
            <InputNumber
              min={0.01}
              precision={2}
              value={payAmount}
              onChange={setPayAmount}
              prefix={currencySymbol(paying.currency)}
              style={{ width: '100%', marginTop: 4 }}
            />
          </>
        )}
      </Modal>

      <Modal
        title={editing ? 'Edit recurring item' : 'Add recurring item'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={save.isPending}
        forceRender
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(v) => save.mutate(v)}
          onValuesChange={(c) => 'type' in c && form.setFieldValue('category_id', undefined)}
        >
          <Form.Item name="type">
            <Radio.Group
              optionType="button"
              buttonStyle="solid"
              options={[
                { label: 'Bill / expense', value: 'expense' },
                { label: 'Income', value: 'income' },
              ]}
            />
          </Form.Item>
          <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, message: 'Enter a name' }]}>
            <Input maxLength={150} placeholder={type === 'income' ? 'Salary' : 'Rent, Netflix…'} />
          </Form.Item>
          <Row gutter={12}>
            <Col span={15}>
              <Form.Item name="amount" label="Amount" rules={[{ required: true, message: 'Enter an amount' }]}>
                <InputNumber min={0.01} max={99999999} precision={2} prefix={currencySymbol(currency)} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={9}>
              <Form.Item name="currency" label="Currency">
                <Select showSearch options={currencies.map((c) => ({ value: c.code, label: c.code }))} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="frequency" label="Repeats">
                <Select options={Object.entries(frequencyLabel).map(([value, label]) => ({ value, label }))} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="next_due_date" label="Next due date" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="category_id" label="Category">
            <Select
              allowClear
              options={categories.filter((c) => c.type === type).map((c) => ({ value: c.id, label: c.name }))}
            />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="reminder_days" label="Remind me (days before)">
                <InputNumber min={0} max={30} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="auto_pay" label="Auto-record" valuePropName="checked" tooltip="Record the transaction automatically on the due date">
                <Switch />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="active" label="Active" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>
    </>
  )
}

export default Recurring
