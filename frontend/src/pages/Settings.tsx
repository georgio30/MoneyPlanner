import { useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button, Card, Col, Form, Input, Row, Select, Typography, message } from 'antd'
import { api, getErrorMessage } from '../api'
import { saveSession } from '../session'
import { useCurrencies, useMe } from '../hooks'
import PageHeader from '../components/PageHeader'
import type { User } from '../types'

function Settings() {
  const queryClient = useQueryClient()
  const { data: me } = useMe()
  const { data: currencies = [] } = useCurrencies()
  const [profile] = Form.useForm<{ name: string; base_currency: string }>()
  const [password] = Form.useForm<{ current_password: string; new_password: string; confirm: string }>()

  useEffect(() => {
    if (me) profile.setFieldsValue({ name: me.name, base_currency: me.base_currency })
  }, [me, profile])

  const saveProfile = useMutation({
    mutationFn: async (v: { name: string; base_currency: string }) => (await api.put<User>('/users/me', v)).data,
    onSuccess: (user) => {
      queryClient.setQueryData(['me'], user)
      // Everything is displayed in the base currency, so refresh all screens.
      queryClient.invalidateQueries()
      message.success('Profile saved')
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  const changePassword = useMutation({
    mutationFn: (v: { current_password: string; new_password: string }) =>
      api.put<{ token: string }>('/users/me/password', { current_password: v.current_password, new_password: v.new_password }),
    onSuccess: ({ data }) => {
      // The change logs out every other session; keep this one with the new token.
      saveSession(data.token)
      password.resetFields()
      message.success('Password changed. Other devices have been logged out.')
    },
    onError: (err) => message.error(getErrorMessage(err)),
  })

  return (
    <>
      <PageHeader title="Settings" />
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card title="Profile">
            <Form form={profile} layout="vertical" onFinish={(v) => saveProfile.mutate(v)}>
              <Form.Item label="Email">
                <Input value={me?.email} disabled />
              </Form.Item>
              <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true }]}>
                <Input maxLength={100} />
              </Form.Item>
              <Form.Item
                name="base_currency"
                label="Base currency"
                extra={
                  me && !me.can_change_currency
                    ? 'Locked: your records are stored in this currency. Transactions in other currencies are converted to it automatically.'
                    : 'All totals, budgets and reports are shown in this currency. It locks once you add data.'
                }
              >
                <Select
                  showSearch
                  optionFilterProp="label"
                  disabled={!!me && !me.can_change_currency}
                  options={currencies.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))}
                />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={saveProfile.isPending}>
                Save profile
              </Button>
            </Form>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="Change password">
            <Form form={password} layout="vertical" onFinish={(v) => changePassword.mutate(v)}>
              <Form.Item name="current_password" label="Current password" rules={[{ required: true }]}>
                <Input.Password autoComplete="current-password" />
              </Form.Item>
              <Form.Item name="new_password" label="New password" rules={[{ required: true, min: 8, message: 'At least 8 characters' }]}>
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Form.Item
                name="confirm"
                label="Confirm new password"
                dependencies={['new_password']}
                rules={[
                  { required: true },
                  ({ getFieldValue }) => ({
                    validator: (_, v) => (v === getFieldValue('new_password') ? Promise.resolve() : Promise.reject(new Error('Passwords do not match'))),
                  }),
                ]}
              >
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Button htmlType="submit" loading={changePassword.isPending}>
                Change password
              </Button>
            </Form>
            <Typography.Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0 }}>
              Exchange rates come from the European Central Bank's daily reference rates and are cached for 12 hours.
            </Typography.Paragraph>
          </Card>
        </Col>
      </Row>
    </>
  )
}

export default Settings
