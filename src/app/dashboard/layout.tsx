import { requireArea } from '@/lib/starterServer'
import MemberShell from './MemberShell'

export const dynamic = 'force-dynamic'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await requireArea('dashboard')
  return <MemberShell>{children}</MemberShell>
}
