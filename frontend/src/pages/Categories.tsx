import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button, Card, Col, Form, Input, Modal, Popconfirm, Radio, Row, Space, Table, Tag, message } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { api, getErrorMessage } from '../api'
import { useCategories, useInvalidateFinance } from '../hooks'
import PageHeader from '../components/PageHeader'
import type { Category, TxType } from '../types'

function CategoryTable({ type, onEdit }: { type: TxType; onEdit: (c: Category) => void }) {
  const { data = [], isPending } = useCategories()
  const invalidate = useInvalidateFinance()
  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/categories/${id}`),
    onSuccess: () => {
      invalidate()
      message.success('Category deleted')
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  return (
    <Table
      rowKey="id"
      size="small"
      loading={isPending}
      pagination={false}
      dataSource={data.filter((c) => c.type === type)}
      columns={[
        { title: 'Name', dataIndex: 'name' },
        { title: 'Transactions', dataIndex: 'transaction_count', align: 'right', width: 120 },
        {
          key: 'actions',
          width: 96,
          render: (_, c) => (
            <Space size={0}>
              <Button type="text" icon={<EditOutlined />} aria-label="Edit" onClick={() => onEdit(c)} />
              <Popconfirm
                title="Delete this category?"
                description={
                  c.transaction_count > 0
                    ? `${c.transaction_count} transaction(s) will become uncategorized, and any budget for it is removed.`
                    : 'Any budget for it is removed.'
                }
                onConfirm={() => remove.mutate(c.id)}
              >
                <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete" />
              </Popconfirm>
            </Space>
          ),
        },
      ]}
    />
  )
}

function Categories() {
  const [form] = Form.useForm<{ name: string; type: TxType }>()
  const invalidate = useInvalidateFinance()
  const [editing, setEditing] = useState<Category | null>(null)
  const [open, setOpen] = useState(false)

  const save = useMutation({
    mutationFn: (v: { name: string; type: TxType }) => (editing ? api.put(`/categories/${editing.id}`, v) : api.post('/categories', v)),
    onSuccess: () => {
      invalidate()
      message.success(editing ? 'Category updated' : 'Category added')
      setOpen(false)
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const openForm = (c: Category | null, type: TxType = 'expense') => {
    setEditing(c)
    form.setFieldsValue(c ? { name: c.name, type: c.type } : { name: '', type })
    setOpen(true)
  }

  return (
    <>
      <PageHeader
        title="Categories"
        subtitle="Organize transactions, budgets and reports"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm(null)}>
            Add category
          </Button>
        }
      />
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card title={<Tag color="orange">Expense categories</Tag>}>
            <CategoryTable type="expense" onEdit={(c) => openForm(c)} />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={<Tag color="blue">Income categories</Tag>}>
            <CategoryTable type="income" onEdit={(c) => openForm(c)} />
          </Card>
        </Col>
      </Row>

      <Modal
        title={editing ? 'Edit category' : 'Add category'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={save.isPending}
        forceRender
      >
        <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
          <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, message: 'Enter a name' }]}>
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item
            name="type"
            label="Type"
            extra={editing && editing.transaction_count > 0 ? 'Type is locked because transactions use this category.' : undefined}
          >
            <Radio.Group
              disabled={!!editing && editing.transaction_count > 0}
              optionType="button"
              buttonStyle="solid"
              options={[
                { label: 'Expense', value: 'expense' },
                { label: 'Income', value: 'income' },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>
    </>
  )
}

export default Categories
