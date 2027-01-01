'use client'
import { Suspense, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Building2, CreditCard, Folders, LayoutDashboard, UserPlus, Users } from 'lucide-react'
import type { Permissions } from '@/lib/usePermissions'

export function portfolioUrl(projects: boolean, group?: string | null) {
  const query = new URLSearchParams()
  if (projects) query.set('view', 'projects')
  if (group && group !== 'all') query.set('group', group)
  return '/dashboard/workspace' + (query.toString() ? '?' + query.toString() : '')
}

// This private directory is governed by a reviewed operator grant. Its
// visibility never changes any of the company or project permission flags.
export function useSignupAccess(p: Permissions) {
  const id = !p.loading && p.isAuthenticated ? p.user?.id : null
  const [access, setAccess] = useState<{ id: string; state: 'allowed' | 'denied' | 'unavailable' } | null>(null)
  useEffect(() => {
    if (!id) {
      setAccess(null)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    async function check(userId: string) {
      const result = await createClient().rpc('cpmreview_can_view_enrollments').abortSignal(signal)
      if (!signal.aborted) setAccess({
        id: userId, state: result.error ? 'unavailable' : result.data === true ? 'allowed' : 'denied',
      })
    }
    void check(id).catch(() => {
      if (!signal.aborted) setAccess({id, state: 'unavailable'})
    })
    return () => controller.abort()
  }, [id])
  if (p.loading) return 'loading'
  if (!id) return 'denied'
  return access?.id === id ? access.state : 'loading'
}

function Links({ permissions: p }: { permissions: Permissions }) {
  const signups = useSignupAccess(p)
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
      ? [
          { label: 'Companies', to: '/dashboard/portfolio', active: path === '/dashboard/portfolio', icon: Building2 },
        ]
      : []),
    ...(signups === 'allowed'
      ? [{ label: 'Signups', to: '/dashboard/portfolio/signups', active: path === '/dashboard/portfolio/signups', icon: UserPlus }]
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
