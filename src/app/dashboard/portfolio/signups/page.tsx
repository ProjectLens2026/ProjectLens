'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, Link2, Lock, RefreshCw, Search } from 'lucide-react'
import { useSignupAccess } from '@/components/PortfolioNav'
import { usePermissions } from '@/lib/usePermissions'
import { createClient } from '@/lib/supabase/client'
import { FREE_HREF, type SignupPlan } from '@/lib/launchPolicy'

type Signup = {
  user_id: string
  name: string
  email: string
  verified: boolean
  company: string | null
  plan: SignupPlan
  member: boolean
  created_at: string | null
  requested_at: string | null
}
type Page = { total: number; rows: Signup[] }
const pageSize = 25
const plans = { free: 'Free', pro: 'Pro', company: 'Company' }
const button = 'inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const field = 'rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800'
const date = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
const fmt = (s: string | null) => s && Number.isFinite(Date.parse(s)) ? date.format(new Date(s)) : '—'

function isPage(value: any): value is Page {
  return Number.isSafeInteger(value?.total) && value.total >= 0 && Array.isArray(value.rows)
    && value.rows.length <= Math.min(pageSize, value.total)
    && value.rows.every((r: any) => r && typeof r.user_id === 'string' && typeof r.email === 'string'
      && typeof r.name === 'string' && (r.company === null || typeof r.company === 'string')
      && typeof r.verified === 'boolean' && typeof r.member === 'boolean'
      && (r.created_at === null || typeof r.created_at === 'string')
      && (r.requested_at === null || typeof r.requested_at === 'string')
      && typeof r.plan === 'string' && Object.prototype.hasOwnProperty.call(plans, r.plan))
}

export default function SignupsPage() {
  const router = useRouter()
  const permissions = usePermissions()
  const access = useSignupAccess(permissions)
  useEffect(() => {
    if (access === 'denied') router.replace('/dashboard/workspace')
  }, [access, router])
  if (access === 'loading') return <p role="status" className="p-5 text-sm text-slate-600">Checking access…</p>
  if (access === 'unavailable') return (
    <p role="alert" className="p-5 text-sm text-red-800">
      Unable to confirm directory access. Check your connection and the enrollment database update.{' '}
      <button type="button" className="font-semibold underline" onClick={() => window.location.reload()}>Retry</button>
    </p>
  )
  if (access !== 'allowed' || !permissions.user) return null
  return <Directory key={permissions.user.id} userId={permissions.user.id} />
}

function Directory({ userId }: { userId: string }) {
  // Keep email searches in component state, away from the URL and browser history.
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  const [plan, setPlan] = useState('all')
  const [offset, setOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const [copy, setCopy] = useState('')
  const [page, setPage] = useState<Page | null>(null)
  const [error, setError] = useState('')
  const pending = !page && !error

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setPage(null)
    setError('')
    async function load() {
      const client = createClient()
      const auth = await client.auth.getUser()
      if (signal.aborted) return
      if (auth.error || auth.data.user?.id !== userId || !auth.data.user.email_confirmed_at) {
        setError('Sign in again with your verified platform account.')
        return
      }
      // The RPC independently checks the current operator grant on every request.
      const result = await client.rpc('cpmreview_list_enrollments', {
        p_search: search, p_plan: plan, p_offset: offset, p_limit: pageSize,
      }).abortSignal(signal)
      if (signal.aborted) return
      if (result.error?.code === '42501') {
        setError('This account does not have access to the signup directory.')
        return
      }
      if (result.error?.code === 'PGRST202' || result.error?.code === '42883') {
        setError('The signup directory needs the enrollment database update.')
        return
      }
      if (result.error || !isPage(result.data)) throw new Error('Unavailable')
      if (offset > 0 && offset >= result.data.total) {
        setOffset(0)
        return
      }
      setPage(result.data)
    }
    void load().catch(() => {
      if (!signal.aborted) setError('Could not load signups. Check your connection and try again.')
    })
    return () => controller.abort()
  }, [userId, search, plan, offset, revision])

  async function copySignupLink() {
    const link = new URL(FREE_HREF, window.location.origin).href
    try {
      await navigator.clipboard.writeText(link)
      setCopy('Copied')
    } catch {
      setCopy(link)
    }
  }
  function refresh() {
    setRevision(n => n + 1)
  }
  return (
    <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 text-sm text-slate-900 md:p-6" data-navigation-controls>
      <div className="mx-auto max-w-[1440px] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#102d4b]">Signups</h1>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
              <Lock size={13} aria-hidden /> Private · Public registrations and plan requests from existing accounts
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={pending} onClick={refresh}>
              <RefreshCw size={15} aria-hidden /> Refresh
            </button>
            <button type="button" className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700" onClick={copySignupLink}>
              <Link2 size={16} aria-hidden /> Copy signup link
            </button>
          </div>
        </div>
        {copy && <div role="status" className="rounded-md border border-blue-100 bg-blue-50 p-3 text-blue-900">
          {copy === 'Copied' ? 'Public signup link copied.' :
            <label>Copy this public link <input readOnly value={copy} className={field + ' w-full sm:w-96'} onFocus={e => e.currentTarget.select()} /></label>}
        </div>}
        <section aria-label="Signup directory" className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center gap-3 p-4">
            <form role="search" className="flex min-w-0 flex-1 gap-2" onSubmit={e => {
              e.preventDefault()
              setSearch(input.trim())
              setOffset(0)
            }}>
              <input type="search" maxLength={320} autoComplete="off" aria-label="Search by name, email or company"
                placeholder="Name, email or company" value={input} onChange={e => setInput(e.target.value)}
                className={field + ' min-w-0 flex-1 md:max-w-md'} />
              <button type="submit" className={button}><Search size={15} aria-hidden /> Search</button>
            </form>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              Plan interest
              <select className={field} value={plan} onChange={e => {
                setSearch(input.trim())
                setPlan(e.target.value)
                setOffset(0)
              }}>
                <option value="all">All plans</option>
                {Object.entries(plans).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {(input || search || plan !== 'all') && <button type="button" className="font-semibold text-blue-700" onClick={() => {
              setInput(''); setSearch(''); setPlan('all'); setOffset(0)
            }}>Clear filters</button>}
          </div>
          {error ? <p role="alert" className="border-t bg-red-50 p-4 text-red-800">
            {error} <button type="button" className="font-semibold underline" onClick={refresh}>Retry</button>
          </p> : !page ? <p role="status" className="border-t p-6 text-slate-600">Loading signups…</p>
          : !page.rows.length ? <p role="status" className="border-t p-6 text-center text-slate-600">
            {search || plan !== 'all' ? 'No signups match these filters.' : 'No public signups or plan requests yet.'}
          </p> : <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Public signups and plan requests by signup date, newest first</caption>
                <thead className="border-y bg-slate-50 text-slate-600">
                  <tr>{['Name and email','Verification','Company provided','Plan interest','Requested','Signed up','Workspace member'].map(title =>
                    <th key={title} scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">{title}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {page.rows.map(row => <tr key={row.user_id} className="hover:bg-slate-50">
                    <th scope="row" className="min-w-[180px] max-w-xs break-words px-4 py-3">
                      <span className="block text-sm font-semibold text-[#102d4b]">{row.name || 'Name unavailable'}</span>
                      <span className="mt-1 block font-normal text-slate-600">{row.email}</span>
                    </th>
                    <td className="px-4 py-3">
                      <span className={'rounded px-2 py-1 font-medium ' + (row.verified ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>
                        {row.verified ? 'Verified' : 'Pending'}
                      </span>
                    </td>
                    <td className="max-w-xs break-words px-4 py-3">{row.company || '—'}</td>
                    <td className="px-4 py-3 font-semibold text-blue-800">{plans[row.plan]}</td>
                    <td className="whitespace-nowrap px-4 py-3">{fmt(row.requested_at)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{fmt(row.created_at)}</td>
                    <td className="px-4 py-3">{row.member ? 'Yes' : 'No'}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
              <p role="status" className="break-all text-xs text-slate-600">
                {offset + 1}–{offset + page.rows.length} of {page.total.toLocaleString('en-US')}{search && ' matching “' + search + '”'}
              </p>
              <div className="flex gap-2">
                <button type="button" className={button} disabled={offset === 0} onClick={() => setOffset(Math.max(0,offset - pageSize))}>
                  <ChevronLeft size={14} aria-hidden /> Previous
                </button>
                <button type="button" className={button} disabled={offset + page.rows.length >= page.total} onClick={() => setOffset(offset + pageSize)}>
                  Next <ChevronRight size={14} aria-hidden />
                </button>
              </div>
            </div>
          </>}
        </section>
        <p className="text-xs leading-5 text-slate-600">
          Dates shown in UTC. Users provide their company names. Plan requests do not change billing or workspace access.
        </p>
      </div>
    </main>
  )
}
