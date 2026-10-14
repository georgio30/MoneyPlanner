import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button, Card, DatePicker, Empty, Form, InputNumber, Input, List, Modal, Popconfirm,
  Space, Tag, Typography, message,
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

function PlannedPurchases({ balance }: { balance: number }) {
  const queryClient = useQueryClient()
  const [form] = Form.useForm<FormValues>()
  const [open, setOpen] = useState(false)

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
                  onClick={() => setStatus.mutate({ id: p.id, status: 'bought' })}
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
