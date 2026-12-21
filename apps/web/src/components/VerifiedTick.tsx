/**
 * The verified tick after a name (PK's list, 20 Dec 2026). One sign for "an admin checked this":
 * people (the "Verified" role, which arrives in `badges`), clubs admins have checked, and official
 * offices. It is separate from any paid plan.
 */
export const VERIFIED = 'Verified';
export const isVerified = (badges: string[]) => badges.includes(VERIFIED);
/** Badges shown as pills: everything except Verified, which is the tick. */
export const pillBadges = (badges: string[]) => badges.filter((b) => b !== VERIFIED);

export function VerifiedTick() {
  return (
    <span className="verified-tick" role="img" aria-label="Verified" title="Verified">
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="currentColor" />
        <path d="m7 12.4 3.2 3.2L17 8.8" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
