'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Building2, ChevronRight, FolderOpen, Plus, RefreshCw, Search, Trash2, Users } from 'lucide-react'
import WorkspaceDialog from '@/components/WorkspaceDialog'
import { usePermissions } from '@/lib/usePermissions'
import { createClient } from '@/lib/supabase/client'
import {
  createCompanyAsPlatformOwner,
  deleteCompanyAsPlatformOwner,
  type PortfolioMember,
  type PortfolioOrg,
  type PortfolioProject,
} from '@/lib/supabase/db'

const blue =
  'inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50'
const plain =
  'inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const field = 'mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-normal'
const count = (n: number) => Number(n).toLocaleString('en-US')
function date(value: string) {
  const d = new Date(value)
  return value && Number.isFinite(d.getTime())
    ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : '—'
}

// These platform RPCs enforce owner access again in Supabase. Keep transport and
// access errors distinct from empty lists (the legacy read helpers conflate them).
async function ownerClient(userId: string) {
  const client = createClient()
  const { data, error } = await client.auth.getUser()
  if (error || data.user?.id !== userId) throw new Error('Session changed')
  return client
}
type Directory = 'platform_portfolio' | 'platform_org_members' | 'platform_org_projects'
async function readRows<T>(
  client: ReturnType<typeof createClient>,
  rpc: Directory,
  signal: AbortSignal,
  orgId?: string,
) {
  const params = orgId ? { p_org_id: orgId } : {}
  const key = rpc === 'platform_portfolio' ? 'org_id' : rpc === 'platform_org_members' ? 'user_id' : 'project_id'
  // Earlier installations may return a JSON array instead of a set of rows.
  // Use their original RPC shape unless a declared total requires pagination.
  const first = await client.rpc(rpc, params, { count: 'exact' }).abortSignal(signal)
  if (first.error || !Array.isArray(first.data)) throw new Error('Directory unavailable')
  if (first.count == null || first.data.length >= first.count) return first.data as T[]
  const rows: T[] = []
  const seen = new Set<string>()
  while (!signal.aborted) {
    const {
      data,
      error,
      count: total,
    } = await client
      .rpc(rpc, params, { count: 'exact' })
      .order(key)
      .range(rows.length, rows.length + 249)
      .abortSignal(signal)
    if (error || !Array.isArray(data)) throw new Error('Directory unavailable')
    for (const row of data) {
      if (!row?.[key] || seen.has(row[key])) throw new Error('Directory changed')
      seen.add(row[key])
      rows.push(row as T)
    }
    if (rows.length >= (total ?? first.count)) return rows
    if (!data.length) throw new Error('Incomplete directory')
  }
  throw new Error('Cancelled')
}

export default function CompaniesPage() {
  const router = useRouter()
  const permissions = usePermissions()
  const allowed = permissions.isPlatformOwner && permissions.isAuthenticated && !!permissions.user?.id
  useEffect(() => {
    if (!permissions.loading && !allowed) router.replace('/dashboard/workspace')
  }, [permissions.loading, allowed, router])
  if (permissions.loading)
    return (
      <p role="status" className="p-5 text-sm text-slate-600">
        Checking access…
      </p>
    )
  if (!allowed || !permissions.user) return null
  // A change in signed-in account must discard all open dialogs and customer data.
  return <Companies key={permissions.user.id} userId={permissions.user.id} currentId={permissions.user.orgId} />
}

function Companies({ userId, currentId }: { userId: string; currentId: string | null }) {
  const [rows, setRows] = useState<PortfolioOrg[] | null>(null)
  const [error, setError] = useState(false)
  const [query, setQuery] = useState('')
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<PortfolioOrg | null>(null)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')
  function reload() {
    setRows(null)
    setError(false)
    setRevision((n) => n + 1)
  }
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    void ownerClient(userId)
      .then((client) => readRows<PortfolioOrg>(client, 'platform_portfolio', signal))
      .then((list) => {
        if (!signal.aborted)
          setRows(list.sort((a, b) => a.org_name.localeCompare(b.org_name, undefined, { numeric: true })))
      })
      .catch(() => {
        if (!signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [userId, revision])

  const search = query.trim().toLowerCase()
  const filtered = (rows || []).filter((o) =>
    [o.org_name, o.primary_admin_name, o.primary_admin_email, o.org_id].some(
      (value) => value && value.toLowerCase().includes(search),
    ),
  )
  const total = (key: 'total_members' | 'active_project_count' | 'project_count' | 'version_count') =>
    count((rows || []).reduce((sum, o) => sum + Number(o[key] || 0), 0))
  const personal = (rows || []).filter((o) => o.account_type === 'personal').length

  return (
    <main
      className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 text-sm text-slate-900 md:p-6"
      data-navigation-controls
    >
      <div className="mx-auto max-w-[1440px] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#102d4b]">Companies</h1>
            <p className="mt-1 text-xs text-slate-600">
              Platform owner access · Manage company workspaces and owner invitations.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className={plain} disabled={!rows && !error} onClick={reload}>
              <RefreshCw size={15} aria-hidden /> Refresh
            </button>
            <button
              type="button"
              className={blue}
              onClick={() => {
                setNotice('')
                setAdding(true)
              }}
            >
              <Plus size={16} aria-hidden /> Add company
            </button>
          </div>
        </div>
        {notice && (
          <p
            role="status"
            className="break-words rounded-md border border-emerald-200 bg-emerald-50 p-3 text-emerald-800"
          >
            {notice}
          </p>
        )}
        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            Could not load companies. Check your platform permissions and connection.{' '}
            <button type="button" onClick={reload} className="font-semibold underline">
              Retry
            </button>
          </p>
        ) : !rows ? (
          <p role="status" className="py-6 text-slate-600">
            Loading companies…
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ['Workspaces', count(rows.length), count(personal) + ' personal'],
                ['Memberships', total('total_members'), 'Across all workspaces'],
                ['Projects', total('project_count'), total('active_project_count') + ' active'],
                ['Schedule versions', total('version_count'), 'Across all projects'],
              ].map(([name, value, note]) => (
                <div key={name} className="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
                  <dt className="text-xs font-semibold text-slate-700">{name}</dt>
                  <dd className="my-1 text-2xl font-bold tabular-nums text-[#102d4b]">{value}</dd>
                  <dd className="text-xs text-slate-500">{note}</dd>
                </div>
              ))}
            </dl>
            <section
              aria-label="Company directory"
              className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <h2 className="flex items-center gap-2 font-semibold">
                  <Building2 size={17} className="text-blue-700" aria-hidden /> Company directory{' '}
                  <span className="text-xs text-slate-500">
                    {count(filtered.length)} of {count(rows.length)}
                  </span>
                </h2>
                <label className="flex w-full items-center gap-2 rounded-md border border-slate-300 px-3 py-2 focus-within:border-blue-500 sm:w-80">
                  <Search size={16} className="text-slate-500" aria-hidden />
                  <input
                    type="search"
                    aria-label="Search companies or administrators"
                    placeholder="Company, administrator or email"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="min-w-0 flex-1 text-sm outline-none"
                  />
                </label>
              </div>
              {!filtered.length ? (
                <p className="border-t p-6 text-center text-slate-600">
                  {rows.length ? 'No matching companies.' : 'No workspaces found.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-y bg-slate-50 text-slate-600">
                      <tr>
                        {[
                          'Company',
                          'Primary admin',
                          'Owners',
                          'Admins',
                          'PMs',
                          'Viewers',
                          'Projects',
                          'Created',
                          'Details',
                        ].map((label) => (
                          <th scope="col" key={label} className="whitespace-nowrap px-3 py-3 font-semibold">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filtered.map((o) => (
                        <tr key={o.org_id} className="cursor-pointer hover:bg-blue-50" onClick={() => setSelected(o)}>
                          <th scope="row" className="min-w-[190px] max-w-xs break-words px-3 py-3">
                            <button
                              type="button"
                              className="text-left text-sm font-semibold text-blue-700 hover:underline"
                              aria-haspopup="dialog"
                            >
                              {o.org_name}
                            </button>
                            <div className="mt-1 font-normal text-slate-500">
                              <span className="capitalize">{o.account_type || '—'}</span> · {o.org_id.slice(0, 8)}
                              {o.org_id === currentId && (
                                <span className="font-semibold text-emerald-700"> · Current workspace</span>
                              )}
                            </div>
                          </th>
                          <td className="px-3 py-3">
                            {o.primary_admin_name}
                            <div className="text-slate-500">{o.primary_admin_email || '—'}</div>
                          </td>
                          {[o.owner_count, o.admin_count, o.pm_count, o.viewer_count].map((value, i) => (
                            <td key={i} className="px-3 py-3 tabular-nums">
                              {count(value)}
                            </td>
                          ))}
                          <td className="whitespace-nowrap px-3 py-3">
                            {count(o.project_count)}
                            <div className="text-slate-500">{count(o.active_project_count)} active</div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-slate-600">{date(o.created_at)}</td>
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              aria-label={'Manage ' + o.org_name}
                              className="flex items-center gap-1 font-semibold text-blue-700"
                            >
                              Manage <ChevronRight size={14} aria-hidden />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
      {adding && (
        <AddCompany
          userId={userId}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setQuery('')
            reload()
          }}
        />
      )}
      {selected && (
        <Company
          key={selected.org_id}
          org={selected}
          userId={userId}
          current={currentId === selected.org_id}
          close={() => setSelected(null)}
          deleted={() => {
            setNotice(selected.org_name + ' was deleted.')
            setSelected(null)
            reload()
          }}
        />
      )}
    </main>
  )
}

function AddCompany({ userId, onClose, onSaved }: { userId: string; onClose: () => void; onSaved: () => void }) {
  const [invitation, setInvitation] = useState<{ name: string; email: string; url: string } | null>(null)
  const [error, setError] = useState('')
  const [copy, setCopy] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || invitation) return
    const fields = new FormData(event.currentTarget)
    const name = String(fields.get('company') || '').trim()
    const email = String(fields.get('email') || '').trim()
    if (!name || !email) {
      setError('Enter a company name and owner email.')
      return
    }
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await ownerClient(userId)
      const result = await createCompanyAsPlatformOwner({
        companyName: name,
        ownerEmail: email,
        ownerName: String(fields.get('owner') || '').trim() || undefined,
        accountType: fields.get('type') === 'enterprise' ? 'enterprise' : 'team',
      })
      if (!result.ok || !result.acceptUrl) {
        setError(result.error || 'Could not confirm creation. Check the directory before retrying.')
        return
      }
      setInvitation({ name, email, url: result.acceptUrl })
      onSaved()
    } catch {
      setError('Could not confirm creation. Refresh the directory before retrying.')
    } finally {
      setBusy(false)
      locked.current = false
    }
  }
  async function copyInvite(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopy('Link copied.')
    } catch {
      setCopy('Select the link above and copy it manually.')
    }
  }
  return (
    <WorkspaceDialog title={invitation ? 'Owner invitation' : 'Add company'} busy={busy} onClose={onClose}>
      {invitation ? (
        <div className="space-y-4 break-words text-sm">
          <p role="status">
            <strong>{invitation.name}</strong> was created. Send this private invitation to{' '}
            <strong>{invitation.email}</strong> to join as owner.
          </p>
          <label className="block font-semibold">
            Invitation link
            <textarea
              className={field + ' font-mono text-xs'}
              readOnly
              rows={3}
              onFocus={(e) => e.target.select()}
              value={invitation.url}
            />
          </label>
          {copy && (
            <p role="status" className="text-xs text-slate-600">
              {copy}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copyInvite(invitation.url)} className={blue}>
              Copy link
            </button>
            <button
              type="button"
              onClick={() => {
                setCopy('')
                setInvitation(null)
              }}
              className={plain}
            >
              Add another
            </button>
            <button type="button" onClick={onClose} className={plain}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form className="space-y-4 text-sm" onSubmit={submit}>
          <p className="text-slate-600">
            CPMreview creates a separate workspace and a private invitation link. You send the link to the owner.
          </p>
          <fieldset className="space-y-3 font-semibold" disabled={busy}>
            <label className="block">
              Company name
              <input className={field} name="company" required />
            </label>
            <label className="block">
              Owner email
              <input className={field} type="email" name="email" required />
            </label>
            <label className="block">
              Owner name <span className="font-normal text-slate-500">(optional)</span>
              <input className={field} name="owner" />
            </label>
            <label className="block">
              Account type
              <select className={field} name="type">
                <option value="team">Team</option>
                <option value="enterprise">Enterprise</option>
              </select>
            </label>
          </fieldset>
          {error && (
            <p role="alert" className="break-words text-red-700">
              {error}
            </p>
          )}
          <footer className="flex justify-end gap-2">
            <button type="button" className={plain} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button className={blue} disabled={busy}>
              {busy ? 'Creating…' : 'Create company'}
            </button>
          </footer>
        </form>
      )}
    </WorkspaceDialog>
  )
}

type Details = { members: PortfolioMember[]; projects: PortfolioProject[] }
function Company({
  org,
  userId,
  current,
  close,
  deleted,
}: {
  org: PortfolioOrg
  userId: string
  current: boolean
  close: () => void
  deleted: () => void
}) {
  const [details, setDetails] = useState<Details | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    setLoadFailed(false)
    void ownerClient(userId)
      .then(async (client) => {
        const [members, projects] = await Promise.all([
          readRows<PortfolioMember>(client, 'platform_org_members', signal, org.org_id),
          readRows<PortfolioProject>(client, 'platform_org_projects', signal, org.org_id),
        ])
        if (!signal.aborted) setDetails({ members, projects })
      })
      .catch(() => {
        if (!signal.aborted) setLoadFailed(true)
      })
    return () => controller.abort()
  }, [userId, org.org_id, retry])
  const confirmed = !!org.org_name.trim() && typed === org.org_name
  async function remove() {
    if (locked.current || !confirmed || !confirming) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await ownerClient(userId)
      const result = await deleteCompanyAsPlatformOwner(org.org_id)
      if (!result.ok) {
        setError(result.error || 'Deletion failed.')
        return
      }
      deleted()
    } catch {
      setError('Could not confirm deletion. Refresh the directory before retrying.')
    } finally {
      setBusy(false)
      locked.current = false
    }
  }
  return (
    <WorkspaceDialog title={confirming ? 'Delete company' : 'Company details'} busy={busy} onClose={close}>
      <div className="space-y-4 break-words text-sm">
        <div>
          <h3 className="font-bold text-slate-900">{org.org_name}</h3>
          <p className="mt-1 text-xs text-slate-500">{org.org_id}</p>
          <p className="mt-1 text-xs text-slate-600">
            {count(org.total_members)} members · {count(org.project_count)} projects · {count(org.version_count)}{' '}
            schedule versions
          </p>
        </div>
        {confirming ? (
          <>
            <p className="rounded-md bg-red-50 p-3 text-red-900">
              Permanently delete this company, its projects, schedule versions, memberships and invitations? This
              cannot be undone. User accounts will remain.
            </p>
            <label className="block font-semibold">
              Type the company name exactly to confirm
              <input
                autoComplete="off"
                className={field}
                value={typed}
                disabled={busy}
                onChange={(e) => {
                  setTyped(e.target.value)
                  setError('')
                }}
              />
            </label>
            {error && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={plain} disabled={busy} onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="rounded-md bg-red-700 px-3 py-2 font-semibold text-white disabled:opacity-40"
                disabled={busy || !confirmed}
                onClick={remove}
              >
                {busy ? 'Deleting…' : 'Permanently delete company'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {current && (
                <Link className={blue} href="/dashboard/workspace?view=projects">
                  Open projects
                </Link>
              )}
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-md border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                onClick={() => {
                  setTyped('')
                  setError('')
                  setConfirming(true)
                }}
              >
                <Trash2 size={14} aria-hidden /> Delete company
              </button>
            </div>
            {loadFailed ? (
              <p role="alert" className="text-red-800">
                Could not load members and projects.{' '}
                <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>
                  Retry
                </button>
              </p>
            ) : !details ? (
              <p role="status">Loading members and projects…</p>
            ) : (
              <>
                <section>
                  <h3 className="mb-2 flex items-center gap-2 font-semibold">
                    <FolderOpen size={16} aria-hidden /> Projects ({count(details.projects.length)})
                  </h3>
                  {!details.projects.length ? (
                    <p className="text-xs text-slate-600">No projects in this workspace.</p>
                  ) : (
                    <ul className="max-h-48 divide-y overflow-y-auto rounded-md border text-xs">
                      {details.projects.map((p) => (
                        <li key={p.project_id} className="p-3">
                          <p className="font-semibold">
                            {p.project_code && p.project_code + ' · '}
                            {p.name}
                          </p>
                          <p className="mt-1 text-slate-600">
                            <span className="capitalize">{p.status?.replace(/_/g, ' ')}</span> ·{' '}
                            {count(p.version_count)} versions{p.created_by_email ? ' · ' + p.created_by_email : ''}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section>
                  <h3 className="mb-2 flex items-center gap-2 font-semibold">
                    <Users size={16} aria-hidden /> Members ({count(details.members.length)})
                  </h3>
                  {!details.members.length ? (
                    <p className="text-xs text-slate-600">No members in this workspace.</p>
                  ) : (
                    <ul className="max-h-48 divide-y overflow-y-auto rounded-md border text-xs">
                      {details.members.map((m) => (
                        <li key={m.user_id} className="p-3">
                          <p className="font-semibold">
                            {m.name || m.email} · <span className="capitalize text-blue-700">{m.role}</span>
                          </p>
                          <p className="mt-1 text-slate-600">
                            {m.email} · Joined {date(m.joined_at)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </WorkspaceDialog>
  )
}
