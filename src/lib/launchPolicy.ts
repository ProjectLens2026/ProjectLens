// Public forms record plan interest only. Access comes from verified membership.
export const SELF_SERVICE_CHECKOUT_ENABLED = false
export const SALES_EMAIL = 'sales@cpmreview.com'
export const SUPPORT_EMAIL = 'support@cpmreview.com'

export type SignupPlan = 'free' | 'pro' | 'company'
export function signupPlan(value: unknown): SignupPlan {
  return value === 'pro' || value === 'company' ? value : 'free'
}
export function signupHref(plan: SignupPlan) {
  return plan === 'free' ? '/start' : '/start?plan=' + plan
}
export function requestAccessHref(plan: Exclude<SignupPlan,'free'>) {
  return '/request-access?plan=' + plan
}
export const FREE_HREF = signupHref('free')
export const PRO_HREF = signupHref('pro')
export const COMPANY_HREF = signupHref('company')

export type PlanRecord = {plan:SignupPlan;company:string|null;requested_at:string|null}
export function readPlanRecord(value: unknown): PlanRecord | null {
  if (value === null) return null
  const data = value as Partial<PlanRecord> | undefined
  if (!data || data.plan !== signupPlan(data.plan)
      || (data.company !== null && typeof data.company !== 'string')
      || (data.requested_at !== null && (typeof data.requested_at !== 'string' || !Number.isFinite(Date.parse(data.requested_at))))) {
    throw new Error('Plan details are unavailable.')
  }
  return {plan:data.plan, company:data.company, requested_at:data.requested_at}
}
