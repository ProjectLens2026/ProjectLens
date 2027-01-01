// User-editable account metadata, query strings and browser storage never unlock the workspace.
export type Access = 'guest' | 'unverified' | 'free' | 'member' | 'unavailable'
type Result = { data: unknown; error: { code?: string } | null }
export const unavailableRpc = (error: {code?:string} | null) => error?.code === 'PGRST202'

export async function checkAccess(
  user: { id:string; email_confirmed_at?:string } | null, enroll: boolean,
  check: () => PromiseLike<Result>, previousMember: () => PromiseLike<Result>
): Promise<Access> {
  if (!user) return 'guest'
  if (!user.email_confirmed_at) return 'unverified'
  try {
    const { data, error } = await check()
    if (!error && (data === 'member' || data === 'free')) return data
    // During the first rollout, the old schema has no plan RPC. Require an
    // existing membership. Timeouts and permission failures never grant access.
    if (!enroll && unavailableRpc(error)) {
      const legacy = await previousMember()
      if (!legacy.error && Array.isArray(legacy.data) && legacy.data.length) return 'member'
    }
  } catch { /* Fail closed without exposing database messages. */ }
  return 'unavailable'
}
export const registrationOpen = (enabled:boolean, result:Result) =>
  enabled && !result.error && result.data === true
export function routeFor(access: Access, area:'dashboard'|'free'|'start'): string|null {
  if (access==='unavailable') return '/access-unavailable'
  if (access==='member') return area==='dashboard' ? null : '/dashboard/workspace'
  if (access==='free') return area==='free' ? null : '/free'
  if (access==='unverified') return '/login?error=email_not_verified'
  return area==='start' ? null : '/login'
}
export function apiStatus(access: Access) {
  if (access === 'member') return 200
  if (access === 'guest') return 401
  if (access === 'unavailable') return 503
  return 403
}
