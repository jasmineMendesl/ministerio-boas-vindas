import type { ReactNode } from 'react'

type PageHeaderProps = {
  title: ReactNode
  actions?: ReactNode
}

export function PageHeader({ title, actions }: PageHeaderProps) {
  return <header className="flex flex-col gap-5 border-b border-[#E5DDCF] pb-5 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold leading-tight tracking-tight text-[#29251E] sm:text-[2rem]">{title}</h1>
    </div>
    {actions && <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">{actions}</div>}
  </header>
}
