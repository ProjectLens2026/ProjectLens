import StarterDashboard from '@/components/StarterDashboard'
import { signupReady } from '@/lib/starterServer'
export const dynamic = 'force-dynamic'
export const metadata = { title:'Sample project · CPMreview', robots:{index:false} }
export default async function SamplePage() {
  return <StarterDashboard sample signupOpen={await signupReady()} />
}
