import { requireArea, signupReady } from '@/lib/starterServer'
import EntryForm from '@/components/EntryForm'
import '../landing.css'
export const metadata = { title:'Start one project free · CPMreview' }
export const dynamic = 'force-dynamic'
export default async function Start() {
  await requireArea('start')
  return <EntryForm start ready={await signupReady()} />
}
