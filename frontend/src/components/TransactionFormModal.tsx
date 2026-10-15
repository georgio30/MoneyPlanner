import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  Button, Col, DatePicker, Divider, Form, Input, InputNumber, Modal, Radio, Row, Select, Space, Typography, message,
} from 'antd'
import dayjs from 'dayjs'
import { api, getErrorMessage } from '../api'
import { currencySymbol, useCategories, useCurrencies, useInvalidateFinance, useMe } from '../hooks'
import type { Category, Transaction, TxType } from '../types'

interface Props {
  open: boolean
  onClose: () => void
  /** Pass a transaction to edit it; omit to create a new one. */
  transaction?: Transaction | null
}

interface FormValues {
  type: TxType
  amount: number
  currency: string
  fx_rate?: number
  category_id?: number
  date: dayjs.Dayjs
  description?: string
}

function TransactionFormModal({ open, onClose, transaction }: Props) {
  const [form] = Form.useForm<FormValues>()
  const invalidate = useInvalidateFinance()
  const [newCategory, setNewCategory] = useState('')
  const { data: me } = useMe()
  const { data: categories = [] } = useCategories()
  const { data: currencies = [] } = useCurrencies()
  const base = me?.base_currency ?? 'USD'
  const type = Form.useWatch('type', form) ?? 'expense'
  const currency = Form.useWatch('currency', form) ?? base
  const editing = !!transaction

  useEffect(() => {
    if (!open) return
    if (transaction) {
      form.setFieldsValue({
        type: transaction.type,
        amount: transaction.amount,
        currency: transaction.currency,
        // Keep the original rate when editing so history doesn't silently change.
        fx_rate: transaction.currency === base ? undefined : transaction.fx_rate,
        category_id: transaction.category_id ?? undefined,
        date: dayjs(transaction.date),
        description: transaction.description ?? undefined,
      })
    } else {
      form.resetFields()
      form.setFieldsValue({ type: 'expense', date: dayjs(), currency: base })
    }
  }, [open, transaction, base, form])

  const addCategory = useMutation({
    mutationFn: async (name: string) => (await api.post<Category>('/categories', { name, type })).data,
    onSuccess: async (category) => {
      await invalidate()
      form.setFieldValue('category_id', category.id)
      setNewCategory('')
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const payload = {
        type: v.type,
        amount: v.amount,
        currency: v.currency,
        fx_rate: v.currency !== base ? v.fx_rate : undefined,
        category_id: v.category_id ?? null,
        description: v.description,
        date: v.date.format('YYYY-MM-DD'),
      }
      return editing ? api.put(`/transactions/${transaction.id}`, payload) : api.post('/transactions', payload)
    },
    onSuccess: () => {
      invalidate()
      message.success(editing ? 'Transaction updated' : 'Transaction added')
      onClose()
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  return (
    <Modal
      title={editing ? 'Edit transaction' : 'Add transaction'}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText={editing ? 'Save' : 'Add'}
      confirmLoading={save.isPending}
      forceRender
      destroyOnHidden={false}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={(v) => save.mutate(v)}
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

        <Row gutter={12}>
          <Col span={15}>
            <Form.Item name="amount" label="Amount" rules={[{ required: true, message: 'Enter an amount' }]}>
              <InputNumber min={0.01} max={99999999} precision={2} prefix={currencySymbol(currency)} style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col span={9}>
            <Form.Item name="currency" label="Currency">
              <Select showSearch options={currencies.map((c) => ({ value: c.code, label: c.code, title: c.name }))} />
            </Form.Item>
          </Col>
        </Row>

        {currency !== base && (
          <Form.Item
            name="fx_rate"
            label={`Exchange rate (1 ${currency} = ? ${base})`}
            extra="Leave empty to use today's reference rate (ECB)."
          >
            <InputNumber min={0.00000001} step={0.0001} stringMode style={{ width: '100%' }} />
          </Form.Item>
        )}

        <Form.Item name="category_id" label="Category">
          <Select
            allowClear
            placeholder="Select a category"
            options={categories.filter((c) => c.type === type).map((c) => ({ label: c.name, value: c.id }))}
            popupRender={(menu) => (
              <>
                {menu}
                <Divider style={{ margin: '8px 0' }} />
                <Space style={{ padding: '0 8px 4px' }}>
                  <Input
                    placeholder="New category"
                    value={newCategory}
                    maxLength={100}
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
        {transaction?.recurring_bill_id && (
          <Typography.Text type="secondary">This transaction was recorded from a recurring bill.</Typography.Text>
        )}
      </Form>
    </Modal>
  )
}

export default TransactionFormModal
