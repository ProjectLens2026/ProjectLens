import { SUPPORT_EMAIL } from '@/lib/launchPolicy'
export default function AccessUnavailable() {
  return <main className="mx-auto mt-20 max-w-md rounded-xl bg-white p-8 shadow">
    <h1 className="text-xl font-bold text-slate-900">We couldn’t verify workspace access</h1>
    <p className="my-5 text-slate-600">Try again in a moment. If this continues, contact CPMreview Support.</p>
    <div className="flex gap-5 font-semibold text-blue-700">
      <a href="/dashboard/workspace">Try again</a><a href="/login">Sign in</a><a href={'mailto:'+SUPPORT_EMAIL}>Contact support</a>
    </div>
  </main>
}
