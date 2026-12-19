/**
 * Profile rules shared by onboarding and edit profile (docs/api-contract.md section 4).
 * The API checks all of this again; this is for instant feedback.
 */
export type StudentType = 'fresher' | 'continuing' | 'alumni';
export type MemberTypeFull = StudentType | 'staff';

export type Me = {
  id: string;
  campus: { slug: string; name: string };
  email: string;
  /** Linked for signing in after graduating (only the member sees it). */
  personalEmail?: string | null;
  memberType: MemberTypeFull | null;
  name: string | null;
  photoUrl: string | null;
  course: string | null;
  yearOfStudy: number | null;
  graduationYear: number | null;
  memberNumber: string | null;
  memberNumberStatus: 'unverified' | 'verified' | 'disputed';
  isUnder18: boolean | null;
  badges: string[];
  isAdmin: boolean;
  profileComplete: boolean;
  /** The saved reg number doesn't match the campus format (saved before the check existed): must be fixed. */
  memberNumberNeedsFix?: boolean;
  /** The course isn't on the campus course list (typed before the list existed): must be picked again. */
  courseNeedsFix?: boolean;
  /** Third day in the app and no feedback yet: show "Enjoying it?". */
  askFeedback?: boolean;
  /** Moved up a year when a new academic year started: asks "You're now in Year {to}, right?". */
  yearCheck?: { from: number; to: number } | null;
  /** When they agreed to the Terms and Privacy policy; null: ask before anything else. */
  termsAcceptedAt?: string | null;
};

export type ProfileInput = {
  name: string;
  memberType: MemberTypeFull;
  course: string;
  yearOfStudy: number | null;
  graduationYear: number | null;
  memberNumber: string;
  isUnder18: boolean | null;
};

export type ProfileErrors = Partial<Record<keyof ProfileInput, string>>;

/** Upper-case, drop spaces and dashes, keep "/" — the same rule the API uses for uniqueness. */
export function normaliseMemberNumber(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]+/g, '');
}

export const MAX_YEAR_OF_STUDY = 6;

export type RegFormat = { pattern: string | null; example: string | null } | null;

/** Same rule as the API's matchesRegFormat: no pattern (or a broken one) means no check. */
export function matchesRegFormat(normalised: string, pattern: string | null | undefined): boolean {
  if (!pattern) return true;
  try { return new RegExp(pattern).test(normalised); } catch { return true; }
}

/** The campus course list, when it has one: courses must be picked from it (GET /api/programmes). */
export type CourseList = Array<{ name: string; years: number }> | null;

/** Years a continuing student can choose for this course (Year 1 is "Fresher"). */
export function continuingYears(course: string, list: CourseList): number[] {
  const years = list?.find((c) => c.name === course)?.years ?? MAX_YEAR_OF_STUDY;
  return Array.from({ length: Math.max(0, years - 1) }, (_, i) => i + 2);
}

export function validateProfile(p: ProfileInput, now = new Date(), reg: RegFormat = null, courses: CourseList = null): ProfileErrors {
  const e: ProfileErrors = {};
  const name = p.name.trim();
  if (name.length < 2) e.name = 'Enter your name as people know you.';
  else if (name.length > 80) e.name = 'Keep your name under 80 characters.';

  if (p.memberType !== 'staff') {
    if (!p.course.trim()) e.course = courses?.length ? 'Choose your course from the list.' : 'Enter your course.';
    else if (courses?.length && !courses.some((c) => c.name === p.course)) e.course = 'Choose your course from the list.';
    else if (p.course.trim().length > 120) e.course = 'Keep the course under 120 characters.';
  }

  if (p.memberType === 'continuing') {
    const allowed = courses?.length && p.course ? continuingYears(p.course, courses) : continuingYears('', null);
    if (p.yearOfStudy == null || !allowed.includes(p.yearOfStudy)) {
      e.yearOfStudy = allowed.length === 0 ? 'This course runs for 1 year, so choose Fresher.' : 'Choose your year of study.';
    }
  }
  if (p.memberType === 'alumni') {
    const y = p.graduationYear;
    if (y == null || !Number.isInteger(y) || y < 1990 || y > now.getFullYear()) e.graduationYear = 'Enter the year you graduated.';
  }

  const n = normaliseMemberNumber(p.memberNumber);
  const label = p.memberType === 'staff' ? 'staff number' : 'registration number';
  // Optional for students and alumni (team decision 25 Nov 2026); staff must give a staff number.
  if (!n) { if (p.memberType === 'staff') e.memberNumber = `Enter your ${label}.`; }
  else if (!/^[A-Z0-9/]+$/.test(n)) e.memberNumber = `Use only letters, numbers and "/" in your ${label}.`;
  else if (n.length < 3 || n.length > 40) e.memberNumber = `That doesn't look like a ${label}.`;
  else if (p.memberType !== 'staff' && !matchesRegFormat(n, reg?.pattern)) {
    e.memberNumber = `That doesn't look like a registration number${reg?.example ? `. It should look like ${reg.example}` : ''}.`;
  }

  if ((p.memberType === 'fresher' || p.memberType === 'continuing') && p.isUnder18 == null) {
    e.isUnder18 = 'Please answer this question.';
  }
  return e;
}

/** The body sent to PATCH /api/me. Fills in what the member type decides on its own. */
export function toPatch(p: ProfileInput) {
  const staff = p.memberType === 'staff';
  return {
    name: p.name.trim(),
    memberType: p.memberType,
    course: staff ? null : p.course.trim(),
    yearOfStudy: p.memberType === 'fresher' ? 1 : p.memberType === 'continuing' ? p.yearOfStudy : null,
    graduationYear: p.memberType === 'alumni' ? p.graduationYear : null,
    memberNumber: p.memberNumber.trim(),
    // Staff and alumni are adults; only current students are asked.
    isUnder18: p.memberType === 'fresher' || p.memberType === 'continuing' ? p.isUnder18 : false,
  };
}

/** Same rule as profileComplete in the contract. */
export function isComplete(me: Pick<Me, 'name' | 'memberType' | 'memberNumber' | 'yearOfStudy' | 'graduationYear' | 'isUnder18'>): boolean {
  if (!me.name || !me.memberType || me.isUnder18 == null) return false;
  if (me.memberType === 'staff' && !me.memberNumber) return false;
  if (me.memberType === 'fresher' || me.memberType === 'continuing') return me.yearOfStudy != null;
  if (me.memberType === 'alumni') return me.graduationYear != null;
  return true;
}

export const memberTypeLabel: Record<MemberTypeFull, string> = {
  fresher: 'Fresher',
  continuing: 'Student',
  alumni: 'Alumni',
  staff: 'Staff',
};
