export function Mark({ light = false }: {light?: boolean}) {
  return <svg viewBox="0 0 44 32" width="44" height="32" aria-hidden="true">
    <rect width="32" height="5" rx="1" fill="#2563eb" />
    <rect y="9" width="44" height="5" rx="1" fill="#dc2626" />
    <rect y="18" width="26" height="5" rx="1" fill="#16a34a" />
    <rect y="27" width="36" height="5" rx="1" fill={light ? '#ebf3ff' : '#142947'} />
  </svg>
}
export default function PublicBrand() {
  return <a href="/" className="lp-brand" aria-label="CPMreview home">
    <Mark />
    <span><b>CPM<span>review</span></b><small>by Nobel Project Management Services</small></span>
  </a>
}
