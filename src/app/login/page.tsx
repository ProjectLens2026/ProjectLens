import { signupReady } from '@/lib/starterServer'
import EntryForm from '@/components/EntryForm'
import '../landing.css'
export const metadata = { title:'Sign in · CPMreview' }
export const dynamic = 'force-dynamic'
export default async function Login({searchParams}:{searchParams:{error?:string}}) {
  return <EntryForm reason={searchParams.error} ready={await signupReady()} />
}
