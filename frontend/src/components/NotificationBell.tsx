import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge, Button, Empty, Flex, Popover, Typography } from 'antd'
import {
  BellOutlined, CheckCircleFilled, CloseCircleFilled, CloseOutlined, ExclamationCircleFilled, InfoCircleFilled,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import { api } from '../api'
import type { AppNotification } from '../types'

dayjs.extend(relativeTime)

const icons: Record<AppNotification['severity'], React.ReactNode> = {
  info: <InfoCircleFilled style={{ color: '#1677ff' }} />,
  success: <CheckCircleFilled style={{ color: '#0ca30c' }} />,
  warning: <ExclamationCircleFilled style={{ color: '#d48806' }} />,
  error: <CloseCircleFilled style={{ color: '#d03b3b' }} />,
}

function NotificationBell() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => (await api.get<{ items: AppNotification[]; unread: number }>('/notifications')).data,
    refetchInterval: 60_000,
  })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] })

  const markRead = useMutation({ mutationFn: (id: number) => api.post(`/notifications/${id}/read`), onSuccess: refresh })
  const markAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: refresh })
  const dismiss = useMutation({ mutationFn: (id: number) => api.delete(`/notifications/${id}`), onSuccess: refresh })

  const items = data?.items ?? []

  const content = (
    <div style={{ width: 'min(360px, calc(100vw - 32px))', maxHeight: 440, overflowY: 'auto' }}>
      {items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="You're all caught up" />
      ) : (
        items.map((n) => (
          <Flex
            key={n.id}
            gap={10}
            align="flex-start"
            style={{
              padding: '10px 8px', borderBottom: '1px solid #f0f0f0', cursor: n.link ? 'pointer' : 'default',
              background: n.read_at ? undefined : '#f5f9ff',
            }}
            onClick={() => {
              if (!n.read_at) markRead.mutate(n.id)
              if (n.link) navigate(n.link)
            }}
          >
            <span style={{ paddingTop: 2 }}>{icons[n.severity]}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Typography.Text strong={!n.read_at}>{n.title}</Typography.Text>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>{n.message}</Typography.Text>
              </div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>{dayjs(n.created_at).fromNow()}</Typography.Text>
            </div>
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined />}
              aria-label="Dismiss"
              onClick={(e) => {
                e.stopPropagation()
                dismiss.mutate(n.id)
              }}
            />
          </Flex>
        ))
      )}
    </div>
  )

  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      content={content}
      title={
        <Flex justify="space-between" align="center">
          <span>Notifications</span>
          {(data?.unread ?? 0) > 0 && (
            <Button type="link" size="small" onClick={() => markAll.mutate()}>
              Mark all read
            </Button>
          )}
        </Flex>
      }
    >
      <Badge count={data?.unread ?? 0} size="small">
        <Button type="text" icon={<BellOutlined style={{ fontSize: 18 }} />} aria-label="Notifications" />
      </Badge>
    </Popover>
  )
}

export default NotificationBell
