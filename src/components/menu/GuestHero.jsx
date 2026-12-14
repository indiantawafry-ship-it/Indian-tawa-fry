// Top block of the guest menu pages: the restaurant photo edge to edge, with a round back button.
export default function GuestHero({ title, line }) {
  return (
    <header className="dm-top">
      <img className="dm-top-photo" src="/brand/hero.webp" alt="Restaurant" width="941" height="472" fetchPriority="high" />
      <a className="dm-back" href="/welcome" aria-label="Back to the welcome page">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </a>
      <h1 className="dm-top-title">{title}</h1>
      <div className="dm-top-line">{line}</div>
      <div className="dm-top-rule" aria-hidden="true"><span /><i /><span /></div>
    </header>
  );
}
