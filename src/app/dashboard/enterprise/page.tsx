import { redirect } from 'next/navigation'
// Older bookmarks and internal links share the authenticated portfolio.
export default function EnterpriseRedirect() {
  redirect('/dashboard/workspace')
}
