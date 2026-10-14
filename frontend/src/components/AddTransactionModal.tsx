import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, DatePicker, Divider, Form, Input, InputNumber, Modal, Radio, Select, Space, message } from 'antd'
import dayjs from 'dayjs'
import { api, getErrorMessage } from '../api'
import type { Category, TxType } from '../types'

interface Props {
  open: boolean
  onClose: () => void
}

interface FormValues {
  type: TxType
  amount: number
  category_id?: number
  date: dayjs.Dayjs
  description?: string
}

function AddTransactionModal({ open, onClose }: Props) {
  const [form] = Form.useForm<FormValues>()
  const queryClient = useQueryClient()
  const [newCategory, setNewCategory] = useState('')
  const type = Form.useWatch('type', form) ?? 'expense'

  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => (await api.get<Category[]>('/categories')).data,
  })

  const addCategory = useMutation({
    mutationFn: async (name: string) =>
      (await api.post<Category>('/categories', { name, type })).data,
    onSuccess: (category) => {
      queryClient.invalidateQueries({ queryKey: ['categories'] })
      form.setFieldValue('category_id', category.id)
      setNewCategory('')
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const addTransaction = useMutation({
    mutationFn: (v: FormValues) =>
      api.post('/transactions', {
        type: v.type,
        amount: v.amount,
        category_id: v.category_id,
        description: v.description,
        date: v.date.format('YYYY-MM-DD'),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
      queryClient.invalidateQueries({ queryKey: ['balance'] })
      message.success('Transaction added')
      form.resetFields()
      onClose()
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  return (
    <Modal
      title="Add transaction"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Add"
      confirmLoading={addTransaction.isPending}
      forceRender
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ type: 'expense', date: dayjs() }}
        onFinish={(v) => addTransaction.mutate(v)}
        onValuesChange={(changed) => {
          if ('type' in changed) form.setFieldValue('category_id', undefined)
        }}
      >
        <Form.Item name="type" label="Type">
          <Radio.Group
            optionType="button"
            buttonStyle="solid"
            options={[
              { label: 'Expense', value: 'expense' },
              { label: 'Income', value: 'income' },
            ]}
          />
        </Form.Item>

        <Form.Item
          name="amount"
          label="Amount"
          rules={[{ required: true, message: 'Enter an amount' }]}
        >
          <InputNumber min={0.01} precision={2} prefix="$" style={{ width: '100%' }} />
        </Form.Item>

        <Form.Item name="category_id" label="Category">
          <Select
            allowClear
            placeholder="Select a category"
            options={categories
              .filter((c) => c.type === type)
              .map((c) => ({ label: c.name, value: c.id }))}
            popupRender={(menu) => (
              <>
                {menu}
                <Divider style={{ margin: '8px 0' }} />
                <Space style={{ padding: '0 8px 4px' }}>
                  <Input
                    placeholder="New category"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                  />
                  <Button
                    type="text"
                    disabled={!newCategory.trim()}
                    loading={addCategory.isPending}
                    onClick={() => addCategory.mutate(newCategory.trim())}
                  >
                    Add
                  </Button>
                </Space>
              </>
            )}
          />
        </Form.Item>

        <Form.Item name="date" label="Date" rules={[{ required: true }]}>
          <DatePicker style={{ width: '100%' }} />
        </Form.Item>

        <Form.Item name="description" label="Description">
          <Input maxLength={255} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

export default AddTransactionModal
