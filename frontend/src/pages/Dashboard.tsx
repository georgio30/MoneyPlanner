import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button, Card, Col, DatePicker, Empty, Layout, Popconfirm, Progress, Row, Space,
  Statistic, Table, Tag, Typography, message,
} from 'antd'
import type { TableProps } from 'antd'
import { DeleteOutlined, LogoutOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { api, getErrorMessage } from '../api'
import AddTransactionModal from '../components/AddTransactionModal'
import PlannedPurchases from '../components/PlannedPurchases'
import type { Transaction } from '../types'

const { Header, Content } = Layout

const money = (n: number) =>
  n.toLocaleString(undefined, { style: 'currency', currency: 'USD' })

function Dashboard() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [month, setMonth] = useState(dayjs())
  const [modalOpen, setModalOpen] = useState(false)

  const token = localStorage.getItem('token')
  const user = JSON.parse(localStorage.getItem('user') ?? 'null') as { name: string } | null
  const monthKey = month.format('YYYY-MM')

  const { data: transactions = [], isPending } = useQuery({
    queryKey: ['transactions', monthKey],
    queryFn: async () =>
      (await api.get<Transaction[]>('/transactions', { params: { month: monthKey } })).data,
    enabled: !!token,
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/transactions/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
      queryClient.invalidateQueries({ queryKey: ['balance'] })
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  if (!token) return <Navigate to="/login" replace />

  const logout = () => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    queryClient.clear()
    navigate('/login')
  }

  const sum = (type: 'income' | 'expense') =>
    transactions.filter((t) => t.type === type).reduce((s, t) => s + Number(t.amount), 0)
  const income = sum('income')
  const expenses = sum('expense')
  const balance = income - expenses

  const byCategory = Object.entries(
    transactions
      .filter((t) => t.type === 'expense')
      .reduce<Record<string, number>>((acc, t) => {
        const key = t.category_name ?? 'Uncategorized'
        acc[key] = (acc[key] ?? 0) + Number(t.amount)
        return acc
      }, {}),
  ).sort((a, b) => b[1] - a[1])

  const columns: TableProps<Transaction>['columns'] = [
    { title: 'Date', dataIndex: 'date', width: 120 },
    { title: 'Description', dataIndex: 'description', render: (v) => v ?? '—' },
    {
      title: 'Category',
      dataIndex: 'category_name',
      render: (v) => (v ? <Tag>{v}</Tag> : '—'),
    },
    {
      title: 'Amount',
      dataIndex: 'amount',
      align: 'right',
      render: (v, t) => (
        <Typography.Text type={t.type === 'income' ? 'success' : 'danger'}>
          {t.type === 'income' ? '+' : '-'}
          {money(Number(v))}
        </Typography.Text>
      ),
    },
    {
      title: '',
      key: 'actions',
      width: 60,
      render: (_, t) => (
        <Popconfirm title="Delete this transaction?" onConfirm={() => remove.mutate(t.id)}>
          <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete" />
        </Popconfirm>
      ),
    },
  ]

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
      >
        <Typography.Title level={4} style={{ color: '#fff', margin: 0 }}>
          Money Planner
        </Typography.Title>
        <Space>
          <Typography.Text style={{ color: '#fff' }}>{user?.name}</Typography.Text>
          <Button icon={<LogoutOutlined />} onClick={logout}>
            Log out
          </Button>
        </Space>
      </Header>

      <Content style={{ padding: 24, maxWidth: 1100, width: '100%', margin: '0 auto' }}>
        <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
          <DatePicker
            picker="month"
            allowClear={false}
            value={month}
            onChange={(v) => v && setMonth(v)}
          />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
            Add transaction
          </Button>
        </Space>

        <Row gutter={[16, 16]}>
          <Col xs={24} md={8}>
            <Card>
              <Statistic title="Income" value={income} precision={2} prefix="$"
                styles={{ content: { color: '#3f8600' } }} />
            </Card>
          </Col>
          <Col xs={24} md={8}>
            <Card>
              <Statistic title="Expenses" value={expenses} precision={2} prefix="$"
                styles={{ content: { color: '#cf1322' } }} />
            </Card>
          </Col>
          <Col xs={24} md={8}>
            <Card>
              <Statistic title="Balance" value={balance} precision={2} prefix="$"
                styles={{ content: { color: balance >= 0 ? '#3f8600' : '#cf1322' } }} />
            </Card>
          </Col>

          <Col xs={24} lg={16}>
            <Card title="Transactions">
              <Table
                rowKey="id"
                loading={isPending}
                columns={columns}
                dataSource={transactions}
                pagination={{ pageSize: 8, hideOnSinglePage: true }}
                scroll={{ x: true }}
              />
            </Card>
          </Col>

          <Col xs={24} lg={8}>
            <Card title="Spending by category">
              {byCategory.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No expenses yet" />
              ) : (
                <Space direction="vertical" style={{ width: '100%' }}>
                  {byCategory.map(([name, total]) => (
                    <div key={name}>
                      <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                        <span>{name}</span>
                        <span>{money(total)}</span>
                      </Space>
                      <Progress
                        percent={Math.round((total / expenses) * 100)}
                        size="small"
                      />
                    </div>
                  ))}
                </Space>
              )}
            </Card>
          </Col>
          <Col xs={24}>
            <PlannedPurchases />
          </Col>
        </Row>
      </Content>

      <AddTransactionModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </Layout>
  )
}

export default Dashboard
