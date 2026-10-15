import { Tag } from 'antd'
import { CheckCircleOutlined, CloseCircleOutlined, ExclamationCircleOutlined } from '@ant-design/icons'
import type { BudgetState } from '../types'

// Status is always icon + label, never color alone.
const config: Record<BudgetState, { color: string; icon: React.ReactNode; label: string }> = {
  ok: { color: 'success', icon: <CheckCircleOutlined />, label: 'On track' },
  warning: { color: 'warning', icon: <ExclamationCircleOutlined />, label: 'Near limit' },
  exceeded: { color: 'error', icon: <CloseCircleOutlined />, label: 'Over budget' },
}

function StatusTag({ state }: { state: BudgetState }) {
  const c = config[state]
  return (
    <Tag color={c.color} icon={c.icon}>
      {c.label}
    </Tag>
  )
}

export default StatusTag
