export function Brand({ href = '#' }: { href?: string }) {
  return <a className="brand aera-brand" href={href} aria-label="Aera — главная">
    <svg className="aera-symbol" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="13" fill="currentColor" /><path d="M11 28 20 11l9 17M15 22h10" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /><circle cx="29" cy="11" r="2" fill="#d5caf3" /></svg>
    <span>Aera<span className="aera-dot">.</span></span>
  </a>;
}
