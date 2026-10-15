import type { ReactNode } from 'react'
import {
  AimOutlined, CheckCircleFilled, ExclamationCircleFilled, PieChartOutlined, RetweetOutlined, WalletOutlined,
} from '@ant-design/icons'

const features = [
  { icon: <PieChartOutlined />, text: 'Budgets that warn you before you overspend' },
  { icon: <RetweetOutlined />, text: 'Recurring bills tracked automatically' },
  { icon: <AimOutlined />, text: 'Savings goals with a clear path to finish' },
]

// Shared input styling for the auth forms; `pl-10` leaves room for the field icon.
export const authInputClass =
  'w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-slate-900 placeholder:text-slate-400 ' +
  'transition focus:border-[#2a78d6] focus:outline-none focus:ring-4 focus:ring-[#2a78d6]/15'

export const authLabelClass = 'mb-1.5 block text-sm font-medium text-slate-700'

export const authButtonClass =
  'w-full rounded-lg bg-[#2a78d6] py-2.5 font-semibold text-white shadow-sm transition ' +
  'hover:bg-[#1f63b8] focus:outline-none focus:ring-4 focus:ring-[#2a78d6]/30 disabled:cursor-not-allowed disabled:opacity-60'

export function FieldIcon({ children }: { children: ReactNode }) {
  return (
    <span className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center pl-3.5 text-slate-400">
      {children}
    </span>
  )
}

export function AuthAlert({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
      <ExclamationCircleFilled className="mt-0.5" />
      <span>{message}</span>
    </div>
  )
}

type Props = {
  title: string
  subtitle: string
  children: ReactNode
  footer: ReactNode
}

function AuthLayout({ title, subtitle, children, footer }: Props) {
  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="relative hidden w-[44%] max-w-xl flex-col justify-between overflow-hidden bg-gradient-to-br from-[#2a78d6] via-[#1f63b8] to-[#163f7a] p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-white/5" />

        <div className="relative flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-xl">
            <WalletOutlined />
          </span>
          <span className="text-xl font-semibold tracking-tight">Money Planner</span>
        </div>

        <div className="relative space-y-8">
          <h2 className="text-4xl font-bold leading-tight">
            Take control of
            <br />
            every dollar.
          </h2>
          <ul className="space-y-4">
            {features.map((f) => (
              <li key={f.text} className="flex items-center gap-3 text-white/90">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15 text-base">
                  {f.icon}
                </span>
                {f.text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative flex items-center gap-2 text-sm text-white/70">
          <CheckCircleFilled /> Your data stays private to your account.
        </p>
      </aside>

      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center justify-center gap-2.5 lg:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2a78d6] text-lg text-white">
              <WalletOutlined />
            </span>
            <span className="text-xl font-semibold tracking-tight text-slate-900">Money Planner</span>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
            <div className="mb-7">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
              <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>
            </div>
            {children}
          </div>

          <p className="mt-6 text-center text-sm text-slate-500">{footer}</p>
        </div>
      </main>
    </div>
  )
}

export default AuthLayout
