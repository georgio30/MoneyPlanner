import { useState } from 'react'
import { useMutation, useQuery, keepPreviousData } from '@tanstack/react-query'
import { Button, Card, DatePicker, Flex, Input, Popconfirm, Select, Space, Statistic, Table, Tag, Tooltip, Typography, message } from 'antd'
import type { TableProps } from 'antd'
import { DeleteOutlined, DownloadOutlined, EditOutlined, PlusOutlined, RetweetOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { api, downloadFile, getErrorMessage } from '../api'
import { useCategories, useInvalidateFinance, useMoney } from '../hooks'
import PageHeader from '../components/PageHeader'
import TransactionFormModal from '../components/TransactionFormModal'
import type { Transaction, TransactionPage, TxType } from '../types'

const { RangePicker } = DatePicker

function Transactions() {
  const { money, base } = useMoney()
  const invalidate = useInvalidateFinance()
  const { data: categories = [] } = useCategories()
  const [range, setRange] = useState<[dayjs.Dayjs, dayjs.Dayjs]>([dayjs().startOf('month'), dayjs().endOf('month')])
  const [type, setType] = useState<TxType | undefined>()
  const [category, setCategory] = useState<string | undefined>()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [modalOpen, setModalOpen] = useState(false)

  const params = {
    from: range[0].format('YYYY-MM-DD'),
    to: range[1].format('YYYY-MM-DD'),
    type,
    category_id: category,
    q: search || undefined,
    page,
    pageSize,
  }

  const { data, isFetching } = useQuery({
    queryKey: ['transactions', params],
    queryFn: async () => (await api.get<TransactionPage>('/transactions', { params })).data,
    placeholderData: keepPreviousData,
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/transactions/${id}`),
    onSuccess: () => {
      invalidate()
      message.success('Transaction deleted')
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const resetPage = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v)
    setPage(1)
  }

  const columns: TableProps<Transaction>['columns'] = [
    { title: 'Date', dataIndex: 'date', width: 110 },
    {
      title: 'Description',
      dataIndex: 'description',
      render: (v, t) => (
        <Space size={6}>
          {v ?? <Typography.Text type="secondary">—</Typography.Text>}
          {t.recurring_bill_id && (
            <Tooltip title="From a recurring bill">
              <RetweetOutlined style={{ color: '#8c8c8c' }} />
            </Tooltip>
          )}
        </Space>
      ),
    },
    { title: 'Category', dataIndex: 'category_name', render: (v) => (v ? <Tag>{v}</Tag> : '—') },
    {
      title: 'Amount',
      dataIndex: 'amount',
      align: 'right',
      render: (_, t) => (
        <div>
          <Typography.Text type={t.type === 'income' ? 'success' : undefined}>
            {t.type === 'income' ? '+' : '−'}
            {money(t.amount, t.currency)}
          </Typography.Text>
          {t.currency !== base && (
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                ≈ {money(t.base_amount)} @ {t.fx_rate}
              </Typography.Text>
            </div>
          )}
        </div>
      ),
    },
    {
      title: '',
      key: 'actions',
      width: 96,
      render: (_, t) => (
        <Space size={0}>
          <Button
            type="text"
            icon={<EditOutlined />}
            aria-label="Edit"
            onClick={() => {
              setEditing(t)
              setModalOpen(true)
            }}
          />
          <Popconfirm title="Delete this transaction?" onConfirm={() => remove.mutate(t.id)}>
            <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete" />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Transactions"
        extra={
          <>
            <Button
              icon={<DownloadOutlined />}
              onClick={() =>
                downloadFile('/reports/transactions.csv', { from: params.from, to: params.to }, 'transactions.csv').catch((e) =>
                  message.error(getErrorMessage(e)),
                )
              }
            >
              Export CSV
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditing(null)
                setModalOpen(true)
              }}
            >
              Add transaction
            </Button>
          </>
        }
      />

      <Card>
        <Flex gap={8} wrap style={{ marginBottom: 16 }}>
          <RangePicker
            allowClear={false}
            value={range}
            onChange={resetPage((v) => v?.[0] && v[1] && setRange([v[0], v[1]]))}
            presets={[
              { label: 'This month', value: [dayjs().startOf('month'), dayjs().endOf('month')] },
              { label: 'Last month', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
              { label: 'Last 90 days', value: [dayjs().subtract(90, 'day'), dayjs()] },
              { label: 'This year', value: [dayjs().startOf('year'), dayjs().endOf('year')] },
            ]}
          />
          <Select
            allowClear
            placeholder="Type"
            style={{ width: 120 }}
            value={type}
            onChange={resetPage(setType)}
            options={[
              { value: 'expense', label: 'Expenses' },
              { value: 'income', label: 'Income' },
            ]}
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Category"
            style={{ width: 180 }}
            value={category}
            onChange={resetPage(setCategory)}
            options={[
              { value: 'none', label: 'Uncategorized' },
              ...categories.map((c) => ({ value: String(c.id), label: c.name })),
            ]}
          />
          <Input.Search
            allowClear
            placeholder="Search description"
            style={{ width: 220 }}
            onSearch={resetPage(setSearch)}
          />
        </Flex>

        <Flex gap={32} wrap style={{ marginBottom: 16 }}>
          <Statistic title="Income" value={data?.totals.income ?? 0} formatter={(v) => money(Number(v))} />
          <Statistic title="Expenses" value={data?.totals.expenses ?? 0} formatter={(v) => money(Number(v))} />
          <Statistic
            title="Net"
            value={data?.totals.net ?? 0}
            formatter={(v) => money(Number(v))}
            styles={{ content: { color: (data?.totals.net ?? 0) >= 0 ? '#3f8600' : '#cf1322' } }}
          />
        </Flex>

        <Table
          rowKey="id"
          loading={isFetching}
          columns={columns}
          dataSource={data?.items}
          scroll={{ x: true }}
          pagination={{
            current: page,
            pageSize,
            total: data?.total ?? 0,
            showSizeChanger: true,
            showTotal: (total) => `${total} transactions`,
            onChange: (p, s) => {
              setPage(s !== pageSize ? 1 : p)
              setPageSize(s)
            },
          }}
        />
      </Card>

      <TransactionFormModal open={modalOpen} transaction={editing} onClose={() => setModalOpen(false)} />
    </>
  )
}

export default Transactions
