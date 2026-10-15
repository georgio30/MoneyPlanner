import { Suspense, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Drawer, Grid, Layout, Menu, Skeleton, Space, Typography } from 'antd'
import type { MenuProps } from 'antd'
import {
  AimOutlined, BarChartOutlined, DashboardOutlined, FileTextOutlined, LogoutOutlined, MenuOutlined,
  PieChartOutlined, RetweetOutlined, SettingOutlined, ShoppingCartOutlined, SwapOutlined, TagsOutlined,
} from '@ant-design/icons'
import NotificationBell from './NotificationBell'
import { useMe } from '../hooks'
import { clearSession, expireSession, sessionProblem, useSessionGuard } from '../session'

const { Header, Sider, Content } = Layout

const items: MenuProps['items'] = [
  { key: '/dashboard', icon: <DashboardOutlined />, label: 'Dashboard' },
  { key: '/transactions', icon: <SwapOutlined />, label: 'Transactions' },
  { key: '/budgets', icon: <PieChartOutlined />, label: 'Budgets' },
  { key: '/recurring', icon: <RetweetOutlined />, label: 'Recurring bills' },
  { key: '/goals', icon: <AimOutlined />, label: 'Savings goals' },
  { key: '/purchases', icon: <ShoppingCartOutlined />, label: 'Shopping' },
  { key: '/analytics', icon: <BarChartOutlined />, label: 'Analytics' },
  { key: '/reports', icon: <FileTextOutlined />, label: 'Reports' },
  { type: 'divider' },
  { key: '/categories', icon: <TagsOutlined />, label: 'Categories' },
  { key: '/settings', icon: <SettingOutlined />, label: 'Settings' },
]

function AppLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const screens = Grid.useBreakpoint()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { data: me } = useMe()
  useSessionGuard()

  // Expired or idle sessions never render the app, even for a moment.
  const problem = sessionProblem()
  if (problem) {
    expireSession(problem === 'missing' ? undefined : problem)
    return <Navigate to="/login" replace />
  }

  const logout = () => {
    clearSession()
    queryClient.clear()
    navigate('/login')
  }

  const menu = (
    <Menu
      mode="inline"
      selectedKeys={[location.pathname]}
      items={items}
      onClick={({ key }) => {
        navigate(key)
        setDrawerOpen(false)
      }}
      style={{ borderInlineEnd: 0 }}
    />
  )
  const isDesktop = screens.lg

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {isDesktop && (
        <Sider theme="light" width={220} style={{ borderInlineEnd: '1px solid #f0f0f0' }}>
          <div style={{ padding: '20px 24px 12px' }}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              Money Planner
            </Typography.Title>
          </div>
          {menu}
        </Sider>
      )}
      <Layout>
        <Header
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            background: '#fff', borderBottom: '1px solid #f0f0f0', padding: '0 16px',
          }}
        >
          <Space>
            {!isDesktop && (
              <>
                <Button type="text" icon={<MenuOutlined />} aria-label="Open menu" onClick={() => setDrawerOpen(true)} />
                <Typography.Text strong>Money Planner</Typography.Text>
              </>
            )}
          </Space>
          <Space size="middle">
            <NotificationBell />
            {screens.sm && <Typography.Text>{me?.name}</Typography.Text>}
            <Button icon={<LogoutOutlined />} onClick={logout}>
              {screens.sm ? 'Log out' : null}
            </Button>
          </Space>
        </Header>
        <Content style={{ padding: screens.md ? 24 : 12, maxWidth: 1280, width: '100%', margin: '0 auto' }}>
          <Suspense fallback={<Skeleton active paragraph={{ rows: 8 }} />}>
            <Outlet />
          </Suspense>
        </Content>
      </Layout>
      <Drawer placement="left" open={drawerOpen} onClose={() => setDrawerOpen(false)} size={260} title="Money Planner">
        {menu}
      </Drawer>
    </Layout>
  )
}

export default AppLayout
