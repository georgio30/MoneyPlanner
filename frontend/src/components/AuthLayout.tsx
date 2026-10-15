import type { ReactNode } from 'react'
import { WalletOutlined } from '@ant-design/icons'

export const authInputClass =
  'w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 placeholder:text-slate-400 ' +
  'focus:border-[#2a78d6] focus:outline-none focus:ring-2 focus:ring-[#2a78d6]/20'

export const authLabelClass = 'mb-1.5 block text-sm font-medium text-slate-700'

export const authButtonClass =
  'w-full rounded-lg bg-[#2a78d6] py-2.5 font-semibold text-white hover:bg-[#1f63b8] disabled:opacity-60'

export function AuthAlert({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
      {message}
    </p>
  )
}

export function AuthNotice({ message }: { message: string }) {
  return (
    <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
      {message}
    </p>
  )
}

type Props = {
  title: string
  children: ReactNode
  footer: ReactNode
}

function AuthLayout({ title, children, footer }: Props) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#2a78d6] text-xl text-white">
            <WalletOutlined />
          </span>
          <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">{children}</div>

        <p className="mt-6 text-center text-sm text-slate-500">{footer}</p>
      </div>
    </div>
  )
}

export default AuthLayout
