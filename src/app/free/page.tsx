import StarterDashboard from '@/components/StarterDashboard'
import { requireArea } from '@/lib/starterServer'
export const dynamic = 'force-dynamic'
export const metadata = { title:'My project · CPMreview', robots:{index:false} }
export default async function FreeProject() {
  await requireArea('free')
  return <StarterDashboard />
}
