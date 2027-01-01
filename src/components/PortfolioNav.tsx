'use client'
import { Suspense } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Building2, CreditCard, Folders, LayoutDashboard, Users } from 'lucide-react'
import type { Permissions } from '@/lib/usePermissions'

export function portfolioUrl(projects: boolean, group?: string | null) {
  const query = new URLSearchParams()
  if (projects) query.set('view', 'projects')
  if (group && group !== 'all') query.set('group', group)
  return '/dashboard/workspace' + (query.toString() ? '?' + query.toString() : '')
}

function Links({ permissions: p }: { permissions: Permissions }) {
  const path = usePathname(),
    params = useSearchParams()
  const workspace = path === '/dashboard/workspace'
  const projects = params.get('view') === 'projects'
  const group = workspace ? params.get('group') : null
  const billing = params.get('tab') === 'billing'
  const links = [
    { label: 'Portfolio', to: portfolioUrl(false, group), active: workspace && !projects, icon: LayoutDashboard },
    {
      label: 'Projects',
      to: portfolioUrl(true, group),
      active: (workspace && projects) || path === '/dashboard/projects',
      icon: Folders,
    },
    ...(p.isPlatformOwner
      ? [{ label: 'Companies', to: '/dashboard/portfolio', active: path === '/dashboard/portfolio', icon: Building2 }]
      : []),
    ...(p.can.manageWorkspace
      ? [
          {
            label: 'Members & access',
            to: '/dashboard/settings?tab=members',
            active: path === '/dashboard/settings' && !billing,
            icon: Users,
          },
        ]
      : []),
    ...(p.can.manageBilling
      ? [
          {
            label: 'Billing',
            to: '/dashboard/settings?tab=billing',
            active: path === '/dashboard/settings' && billing,
            icon: CreditCard,
          },
        ]
      : []),
  ]
  return (
    <nav
      aria-label="Portfolio workspace"
      className="flex shrink-0 gap-3 sm:gap-5 overflow-x-auto bg-white border-b border-slate-200 px-4 sm:px-7"
    >
      {links.map(({ label, to, active, icon: Icon }) => (
        <Link
          key={label}
          href={to}
          prefetch={false}
          aria-current={active ? 'page' : undefined}
          className={
            'inline-flex shrink-0 gap-2 items-center py-3 px-1.5 text-sm font-semibold border-b-[3px] hover:text-blue-700 ' +
            (active ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-700')
          }
        >
          <Icon size={16} aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  )
}
export default function PortfolioNav({ permissions }: { permissions: Permissions }) {
  return (
    <Suspense fallback={<div className="h-12 border-b bg-white" />}>
      <Links permissions={permissions} />
    </Suspense>
  )
}
