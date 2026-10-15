import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Button, Card, Col, DatePicker, Drawer, Dropdown, Empty, Flex, Form, Input, InputNumber, Modal, Popconfirm, Progress,
  Radio, Row, Statistic, Table, Tag, Typography, message,
} from 'antd'
import { CheckCircleOutlined, ClockCircleOutlined, DeleteOutlined, MoreOutlined, PlusOutlined, WarningOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { api, getErrorMessage } from '../api'
import { currencySymbol, useInvalidateFinance, useMoney } from '../hooks'
import PageHeader from '../components/PageHeader'
import type { Goal, GoalContribution } from '../types'

interface GoalForm {
  name: string
  target_amount: number
  target_date?: dayjs.Dayjs
}

interface ContributionForm {
  direction: 'deposit' | 'withdraw'
  amount: number
  date: dayjs.Dayjs
  note?: string
}

function PaceTag({ goal }: { goal: Goal }) {
  if (goal.status === 'completed') return <Tag color="success" icon={<CheckCircleOutlined />}>Reached</Tag>
  if (goal.status === 'archived') return <Tag>Archived</Tag>
  if (goal.on_track === true) return <Tag color="success" icon={<CheckCircleOutlined />}>On track</Tag>
  if (goal.on_track === false) return <Tag color="warning" icon={<WarningOutlined />}>Behind</Tag>
  return <Tag icon={<ClockCircleOutlined />}>No deadline</Tag>
}

function History({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const { money } = useMoney()
  const invalidate = useInvalidateFinance()
  const { data = [], isPending, refetch } = useQuery({
    queryKey: ['goals', goal.id, 'contributions'],
    queryFn: async () => (await api.get<GoalContribution[]>(`/goals/${goal.id}/contributions`)).data,
  })
  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/goals/${goal.id}/contributions/${id}`),
    onSuccess: () => {
      invalidate()
      refetch()
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })
  return (
    <Drawer open title={`${goal.name} · history`} onClose={onClose} size={420}>
      <Table
        rowKey="id"
        size="small"
        loading={isPending}
        dataSource={data}
        pagination={false}
        columns={[
          { title: 'Date', dataIndex: 'date', width: 105 },
          { title: 'Note', dataIndex: 'note', render: (v) => v ?? '—' },
          {
            title: 'Amount',
            dataIndex: 'amount',
            align: 'right',
            render: (v: number) => <Typography.Text type={v < 0 ? 'danger' : 'success'}>{v > 0 ? '+' : '−'}{money(Math.abs(v))}</Typography.Text>,
          },
          {
            key: 'x',
            width: 40,
            render: (_, c) => (
              <Popconfirm title="Remove this entry?" onConfirm={() => remove.mutate(c.id)}>
                <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Delete" />
              </Popconfirm>
            ),
          },
        ]}
      />
    </Drawer>
  )
}

function Goals() {
  const { money, base } = useMoney()
  const invalidate = useInvalidateFinance()
  const [goalForm] = Form.useForm<GoalForm>()
  const [moneyForm] = Form.useForm<ContributionForm>()
  const [editing, setEditing] = useState<Goal | null>(null)
  const [goalOpen, setGoalOpen] = useState(false)
  const [contributing, setContributing] = useState<Goal | null>(null)
  const [history, setHistory] = useState<Goal | null>(null)

  const { data, isPending } = useQuery({
    queryKey: ['goals'],
    queryFn: async () => (await api.get<{ items: Goal[]; summary: { saved: number; target: number } }>('/goals')).data,
  })
  const onError = (err: unknown) => message.error(getErrorMessage(err))

  const saveGoal = useMutation({
    mutationFn: (v: GoalForm & { status?: Goal['status'] }) => {
      const payload = { name: v.name, target_amount: v.target_amount, target_date: v.target_date?.format('YYYY-MM-DD') ?? null, status: v.status }
      return editing ? api.put(`/goals/${editing.id}`, payload) : api.post('/goals', payload)
    },
    onSuccess: () => {
      invalidate()
      setGoalOpen(false)
    },
    onError,
  })
  const setStatus = useMutation({
    mutationFn: ({ g, status }: { g: Goal; status: Goal['status'] }) =>
      api.put(`/goals/${g.id}`, { name: g.name, target_amount: g.target_amount, target_date: g.target_date, status }),
    onSuccess: () => invalidate(),
    onError,
  })
  const remove = useMutation({ mutationFn: (id: number) => api.delete(`/goals/${id}`), onSuccess: () => invalidate(), onError })
  const contribute = useMutation({
    mutationFn: (v: ContributionForm) =>
      api.post(`/goals/${contributing!.id}/contributions`, {
        amount: v.direction === 'withdraw' ? -v.amount : v.amount,
        date: v.date.format('YYYY-MM-DD'),
        note: v.note,
      }),
    onSuccess: () => {
      invalidate()
      message.success('Saved')
      setContributing(null)
    },
    onError,
  })

  const openGoal = (g: Goal | null) => {
    setEditing(g)
    goalForm.setFieldsValue(
      g ? { name: g.name, target_amount: g.target_amount, target_date: g.target_date ? dayjs(g.target_date) : undefined } : { name: '', target_amount: undefined, target_date: undefined },
    )
    setGoalOpen(true)
  }
  const openContribution = (g: Goal, direction: ContributionForm['direction'] = 'deposit') => {
    moneyForm.setFieldsValue({ direction, amount: g.monthly_needed && direction === 'deposit' ? g.monthly_needed : undefined, date: dayjs(), note: undefined })
    setContributing(g)
  }

  const goals = data?.items ?? []

  return (
    <>
      <PageHeader
        title="Savings goals"
        subtitle="Money you set aside here is treated as spoken for when judging what you can afford."
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openGoal(null)}>
            New goal
          </Button>
        }
      />

      {goals.length > 0 && (
        <Card size="small" style={{ marginBottom: 16 }}>
          <Flex gap={32} wrap>
            <Statistic title="Total saved" value={data?.summary.saved ?? 0} formatter={(v) => money(Number(v))} />
            <Statistic title="Total targets" value={data?.summary.target ?? 0} formatter={(v) => money(Number(v))} />
          </Flex>
        </Card>
      )}

      {!isPending && goals.length === 0 ? (
        <Card>
          <Empty description="Set a target, like an emergency fund or a trip, and track your progress.">
            <Button type="primary" onClick={() => openGoal(null)}>Create a goal</Button>
          </Empty>
        </Card>
      ) : (
        <Row gutter={[16, 16]}>
          {goals.map((g) => (
            <Col xs={24} md={12} xl={8} key={g.id}>
              <Card
                loading={isPending}
                title={g.name}
                style={{ opacity: g.status === 'archived' ? 0.65 : 1 }}
                extra={
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [
                        { key: 'edit', label: 'Edit' },
                        { key: 'withdraw', label: 'Withdraw', disabled: g.saved <= 0 },
                        { key: 'history', label: 'History' },
                        g.status === 'archived' ? { key: 'restore', label: 'Restore' } : { key: 'archive', label: 'Archive' },
                        { type: 'divider' },
                        { key: 'delete', label: 'Delete', danger: true },
                      ],
                      onClick: ({ key }) => {
                        if (key === 'edit') openGoal(g)
                        if (key === 'withdraw') openContribution(g, 'withdraw')
                        if (key === 'history') setHistory(g)
                        if (key === 'archive') setStatus.mutate({ g, status: 'archived' })
                        if (key === 'restore') setStatus.mutate({ g, status: 'active' })
                        if (key === 'delete')
                          Modal.confirm({
                            title: `Delete "${g.name}"?`,
                            content: 'Its contribution history is deleted too.',
                            okButtonProps: { danger: true },
                            okText: 'Delete',
                            onOk: () => remove.mutateAsync(g.id),
                          })
                      },
                    }}
                  >
                    <Button type="text" icon={<MoreOutlined />} aria-label="Goal actions" />
                  </Dropdown>
                }
              >
                <Flex gap={16} align="center">
                  <Progress type="circle" percent={g.percent} size={88} strokeColor="#2a78d6" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Typography.Title level={4} style={{ margin: 0 }}>{money(g.saved)}</Typography.Title>
                    <Typography.Text type="secondary">of {money(g.target_amount)}</Typography.Text>
                    <div style={{ marginTop: 6 }}>
                      <PaceTag goal={g} />
                    </div>
                  </div>
                </Flex>
                <div style={{ marginTop: 12, fontSize: 13 }}>
                  {g.target_date && g.status === 'active' && (
                    <Typography.Paragraph style={{ margin: 0 }}>
                      Save <b>{money(g.monthly_needed ?? 0)}/month</b> to reach it by {dayjs(g.target_date).format('D MMM YYYY')}
                    </Typography.Paragraph>
                  )}
                  {g.status === 'active' && (
                    <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
                      {g.projected_date
                        ? `At your recent pace (${money(g.avg_monthly)}/mo): ${dayjs(g.projected_date).format('MMM YYYY')}`
                        : 'No contributions in the last 90 days'}
                    </Typography.Paragraph>
                  )}
                </div>
                {g.status !== 'archived' && (
                  <Button block style={{ marginTop: 12 }} icon={<PlusOutlined />} onClick={() => openContribution(g)}>
                    Add money
                  </Button>
                )}
              </Card>
            </Col>
          ))}
        </Row>
      )}

      <Modal
        title={editing ? 'Edit goal' : 'New savings goal'}
        open={goalOpen}
        onCancel={() => setGoalOpen(false)}
        onOk={() => goalForm.submit()}
        confirmLoading={saveGoal.isPending}
        forceRender
      >
        <Form form={goalForm} layout="vertical" onFinish={(v) => saveGoal.mutate({ ...v, status: editing?.status })}>
          <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, message: 'Name your goal' }]}>
            <Input maxLength={150} placeholder="Emergency fund" />
          </Form.Item>
          <Form.Item name="target_amount" label="Target amount" rules={[{ required: true, message: 'Enter a target' }]}>
            <InputNumber min={0.01} max={99999999} precision={2} prefix={currencySymbol(base)} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="target_date" label="Target date (optional)">
            <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={contributing ? contributing.name : ''}
        open={!!contributing}
        onCancel={() => setContributing(null)}
        onOk={() => moneyForm.submit()}
        confirmLoading={contribute.isPending}
        forceRender
      >
        <Form form={moneyForm} layout="vertical" onFinish={(v) => contribute.mutate(v)}>
          <Form.Item name="direction">
            <Radio.Group
              optionType="button"
              buttonStyle="solid"
              options={[
                { label: 'Add money', value: 'deposit' },
                { label: 'Withdraw', value: 'withdraw' },
              ]}
            />
          </Form.Item>
          <Form.Item name="amount" label="Amount" rules={[{ required: true, message: 'Enter an amount' }]}>
            <InputNumber min={0.01} max={99999999} precision={2} prefix={currencySymbol(base)} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="date" label="Date" rules={[{ required: true }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="note" label="Note">
            <Input maxLength={255} />
          </Form.Item>
        </Form>
      </Modal>

      {history && <History goal={history} onClose={() => setHistory(null)} />}
    </>
  )
}

export default Goals
