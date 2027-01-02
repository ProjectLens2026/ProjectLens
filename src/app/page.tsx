import { ArrowRight, Building2, GanttChart, Check, ClipboardList, FileUp, Folder, TrendingUp } from 'lucide-react'
import PublicBrand, { Mark } from '@/components/PublicBrand'
import { COMPANY_HREF, PRO_HREF, SUPPORT_EMAIL } from '@/lib/launchPolicy'
import { signupReady } from '@/lib/starterServer'
import './landing.css'

export const dynamic = 'force-dynamic'

function Preview() {
  return <a href="/sample" className="lp-preview" aria-label="Explore the Riverside Medical Center sample project">
    <div className="lp-samplebar"><b><Mark light />CPMreview</b><span>Sample project <ArrowRight size={15} /></span></div>
    <div className="lp-samplebody">
      <h2>Riverside Medical Center</h2>
      <h3>Milestone variance</h3>
      <div className="lp-event"><strong>Electrical energization</strong><span>7 days late</span></div>
      <div className="lp-gantt">
        <div><b>Baseline</b>08 May 2027</div><div className="lp-line"><i /></div>
        <div><b>Latest update</b>15 May 2027</div><div className="lp-line lp-line-now"><i /></div>
      </div>
      <div className="lp-question"><ClipboardList size={30} /><div><strong>Meeting follow-up</strong>Confirm the switchgear delivery date with the GC.</div></div>
    </div>
  </a>
}

const steps = [
  [FileUp, 'Upload a schedule', 'Open an XER or XML file without installing P6 or Microsoft Project.'],
  [TrendingUp, 'Spot the changes', 'Review late milestones and upcoming work.'],
  [ClipboardList, 'Prepare for the meeting', 'Turn schedule changes into clear questions.'],
] as const

export default async function Home() {
  const ready = await signupReady()
  const action = ready ? 'Start one project free' : 'Check signup availability'
  const plans = [
    { name: 'Free', intro: 'One project', icon: Folder, link: '/start', cta: action,
      features: ['Baseline vs. latest update', 'Today’s critical starts and finishes', '14-day lookahead', 'Five biggest milestone delays'] },
    { name: 'Pro', intro: 'For one project team', icon: GanttChart, link: PRO_HREF, cta: ready ? 'Start free and ask about Pro' : 'Check Pro availability',
      plus: 'Everything in Free, plus', features: ['Project Tracker and Filters', 'Full milestone history and variance', 'Critical and float paths', 'Team actions, meeting briefs and exports'] },
    { name: 'Company', intro: 'For multiple projects', icon: Building2, link: COMPANY_HREF, cta: ready ? 'Start free and ask about Company' : 'Check Company availability',
      plus: 'Everything in Pro, plus', features: ['Portfolio dashboard', 'Multiple projects and groups', 'Team invitations', 'Company roles and project access'] },
  ]
  return <div className="lp">
    <header className="lp-head">
      <div className="lp-wrap">
        <PublicBrand />
        <nav aria-label="Explore CPMreview">
          <a href="#how">How it works</a><a href="#plans">Plans</a><a href="#company">For companies</a>
        </nav>
        <div className="lp-account"><a href="/login">Sign in</a><a href={ready?'/start':'/sample'} className="lp-btn">{ready ? 'Start free' : 'View sample'}</a></div>
      </div>
    </header>
    <main>
      <section className="lp-hero">
        <div className="lp-wrap">
          <div className="lp-message">
            <p className="lp-tag">Construction schedule tracking</p>
            <h1>See what slipped.<br /><span>Know what to ask.</span></h1>
            <p className="lp-body"><strong>No P6 experience? No problem.</strong> Upload the schedule your contractor sends you. CPMreview shows what’s due next. Compare it with your baseline to see what slipped before your next site meeting.</p>
            <div className="lp-buttons"><a className="lp-btn" href={ready?'/start':'/sample'}>{ready?action:'Explore sample project'}</a>
              <a className="lp-btn lp-outline" href={ready?'/sample':'#plans'}>{ready?'Explore sample project':'Compare plans'}</a></div>
            <p className="lp-support">Primavera P6 (.xer) <span>·</span> Microsoft Project (.xml)</p>
          </div>
          <Preview />
        </div>
      </section>
      <section id="how" aria-label="How it works" className="lp-wrap lp-steps">
        {steps.map(([Icon,title,copy]) => <div key={title}>
          <Icon strokeWidth={1.65} aria-hidden="true" /><div><h2>{title}</h2><p>{copy}</p>
            {Icon === FileUp && <details className="lp-export">
              <summary>Have an .mpp file?</summary>
              <p>In Microsoft Project desktop, choose File → Save As, select XML and save a copy. Upload the .xml file to CPMreview. For comparisons, use the same format for both schedules.</p>
            </details>}
          </div>
        </div>)}
      </section>
      <section id="plans" className="lp-plans">
        <div className="lp-wrap">
          <h2>Start with one project.</h2>
          <p>{ready?'Every new account starts on Free. Choose Pro or Company to tell us which features you need.':'New registrations are paused. Explore the sample project without an account.'}</p>
          <div className="lp-cards">
            {plans.map(({name,intro,icon: Icon,link,cta,plus,features}) =>
              <article key={name} id={name === 'Company' ? 'company' : undefined}>
                <div className="lp-plan-title"><Icon strokeWidth={1.75} aria-hidden="true" /><div><h3>{name}</h3><p>{intro}</p></div></div>
                {plus && <strong>{plus}</strong>}
                <ul>{features.map(f => <li key={f}><Check size={18} strokeWidth={2.7} aria-hidden="true" />{f}</li>)}</ul>
                <a href={link} className={'lp-btn' + (plus ? ' lp-outline' : '')}>{cta}</a>
              </article>)}
          </div>
          <p className="lp-explain">Free includes one baseline and one replaceable update. No card required. Selecting a paid plan records your interest. Paid features require separate activation.</p>
        </div>
      </section>
    </main>
    <footer><div className="lp-wrap"><span>CPMreview by Nobel Project Management Services</span>
      <a href={'mailto:' + SUPPORT_EMAIL}>Support</a><a href="/login">Sign in</a></div></footer>
  </div>
}
