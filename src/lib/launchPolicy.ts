// Paid plans are provisioned directly by the team. No automatic trial or checkout.
export const SELF_SERVICE_CHECKOUT_ENABLED = false
export const SALES_EMAIL = 'sales@cpmreview.com'
export const SUPPORT_EMAIL = 'support@cpmreview.com'
function inquire(subject: string, lines: string[]) {
  return 'mailto:' + SALES_EMAIL + '?subject=' + encodeURIComponent('CPMreview · ' + subject)
    + '&body=' + encodeURIComponent(lines.join('\r\n'))
}
export const PRO_HREF = inquire('Pro access', [
  'Hello CPMreview,', '', 'I would like to discuss Pro access for one project.', '', 'Name and company', 'Schedule format', 'Team size',
])
export const COMPANY_HREF = inquire('Company access', [
  'Hello CPMreview,', '', 'Please contact me about a company workspace.', '', 'Company', 'Number of projects', 'Number of users',
])
export const FREE_HREF = inquire('Free project', [
  'Hello CPMreview,', '', 'Please let me know when I can start my free project.',
])
