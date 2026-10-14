import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert, Button, Card, DatePicker, Empty, Form, InputNumber, Input, List, Modal, Popconfirm,
  Space, Statistic, Tag, Typography, message,
} from 'antd'
import { CheckOutlined, CloseOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { api, getErrorMessage } from '../api'
import type { PlannedPurchase, PurchaseStatus } from '../types'

interface FormValues {
  name: string
  estimated_cost: number
  target_date?: dayjs.Dayjs
}

const statusColor: Record<PurchaseStatus, string> = {
  planned: 'blue',
  bought: 'green',
  cancelled: 'default',
}

const money = (n: number) =>
  n.toLocaleString(undefined, { style: 'currency', currency: 'USD' })

interface Verdict {
  level: 'success' | 'warning' | 'error'
  title: string
  text: string
}

function assess(balance: number, cost: number): Verdict {
  const after = balance - cost
  if (after < 0) {
    return {
      level: 'error',
      title: 'Not a good decision',
      text: `You don't have enough balance. This would put you ${money(-after)} in the red.`,
    }
  }
  if (cost > balance * 0.5) {
    return {
      level: 'warning',
      title: 'Risky',
      text: `You can afford it, but it uses ${Math.round((cost / balance) * 100)}% of your balance and leaves only ${money(after)}.`,
    }
  }
  return {
    level: 'success',
    title: 'Looks like a good decision',
    text: `You can comfortably afford it and still keep ${money(after)}.`,
  }
}

function PlannedPurchases() {
  const queryClient = useQueryClient()
  const [form] = Form.useForm<FormValues>()
  const [open, setOpen] = useState(false)
  const [buying, setBuying] = useState<PlannedPurchase | null>(null)

  const { data: totals } = useQuery({
    queryKey: ['balance'],
    queryFn: async () =>
      (await api.get<{ income: number; expenses: number; balance: number }>('/transactions/balance')).data,
  })
  const balance = totals?.balance ?? 0

  const buy = useMutation({
    mutationFn: (id: number) => api.post(`/planned-purchases/${id}/buy`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['planned-purchases'] })
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
      queryClient.invalidateQueries({ queryKey: ['balance'] })
      message.success('Purchase recorded as an expense')
      setBuying(null)
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const { data: purchases = [], isPending } = useQuery({
    queryKey: ['planned-purchases'],
    queryFn: async () => (await api.get<PlannedPurchase[]>('/planned-purchases')).data,
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['planned-purchases'] })

  const create = useMutation({
    mutationFn: (v: FormValues) =>
      api.post('/planned-purchases', {
        name: v.name,
        estimated_cost: v.estimated_cost,
        target_date: v.target_date?.format('YYYY-MM-DD'),
      }),
    onSuccess: () => {
      refresh()
      form.resetFields()
      setOpen(false)
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: PurchaseStatus }) =>
      api.patch(`/planned-purchases/${id}`, { status }),
    onSuccess: refresh,
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/planned-purchases/${id}`),
    onSuccess: refresh,
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const plannedTotal = purchases
    .filter((p) => p.status === 'planned')
    .reduce((s, p) => s + Number(p.estimated_cost), 0)

  return (
    <Card
      title="Planned purchases"
      extra={
        <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
          Add
        </Button>
      }
    >
      {purchases.length > 0 && (
        <Typography.Paragraph type="secondary">
          Planned total: <b>{money(plannedTotal)}</b>
          {plannedTotal > balance && (
            <Typography.Text type="danger"> — exceeds this month's balance</Typography.Text>
          )}
        </Typography.Paragraph>
      )}

      <List
        loading={isPending}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing planned yet" /> }}
        dataSource={purchases}
        renderItem={(p) => (
          <List.Item
            actions={[
              p.status === 'planned' && (
                <Button
                  key="bought"
                  type="text"
                  icon={<CheckOutlined />}
                  aria-label="Mark as bought"
                  onClick={() => setBuying(p)}
                />
              ),
              p.status === 'planned' && (
                <Button
                  key="cancel"
                  type="text"
                  icon={<CloseOutlined />}
                  aria-label="Cancel"
                  onClick={() => setStatus.mutate({ id: p.id, status: 'cancelled' })}
                />
              ),
              <Popconfirm key="delete" title="Delete this item?" onConfirm={() => remove.mutate(p.id)}>
                <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete" />
              </Popconfirm>,
            ].filter(Boolean)}
          >
            <List.Item.Meta
              title={
                <Space>
                  <span style={p.status === 'cancelled' ? { textDecoration: 'line-through' } : undefined}>
                    {p.name}
                  </span>
                  <Tag color={statusColor[p.status]}>{p.status}</Tag>
                </Space>
              }
              description={`${money(Number(p.estimated_cost))}${p.target_date ? ` · by ${p.target_date}` : ''}`}
            />
          </List.Item>
        )}
      />

      {buying && (() => {
        const cost = Number(buying.estimated_cost)
        const verdict = assess(balance, cost)
        return (
          <Modal
            title={`Buy "${buying.name}"?`}
            open
            onCancel={() => setBuying(null)}
            onOk={() => buy.mutate(buying.id)}
            okText={verdict.level === 'error' ? 'Buy anyway' : 'Confirm purchase'}
            okButtonProps={{ danger: verdict.level === 'error' }}
            confirmLoading={buy.isPending}
          >
            <Space size="large" style={{ margin: '12px 0' }}>
              <Statistic title="Balance now" value={balance} precision={2} prefix="$" />
              <Statistic title="Cost" value={cost} precision={2} prefix="$" />
              <Statistic
                title="After purchase"
                value={balance - cost}
                precision={2}
                prefix="$"
                styles={{ content: { color: balance - cost < 0 ? '#cf1322' : undefined } }}
              />
            </Space>
            <Alert type={verdict.level} showIcon message={verdict.title} description={verdict.text} />
            <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>
              Confirming will record {money(cost)} as an expense dated today.
            </Typography.Paragraph>
          </Modal>
        )
      })()}

      <Modal
        title="Add planned purchase"
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        okText="Add"
        confirmLoading={create.isPending}
        forceRender
      >
        <Form form={form} layout="vertical" onFinish={(v) => create.mutate(v)}>
          <Form.Item name="name" label="Name" rules={[{ required: true, message: 'Enter a name' }]}>
            <Input maxLength={150} />
          </Form.Item>
          <Form.Item
            name="estimated_cost"
            label="Estimated cost"
            rules={[{ required: true, message: 'Enter the estimated cost' }]}
          >
            <InputNumber min={0.01} precision={2} prefix="$" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="target_date" label="Target date">
            <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  )
}

export default PlannedPurchases
