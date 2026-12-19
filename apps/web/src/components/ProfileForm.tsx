import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, disputeMemberNumber, updateMe } from '../lib/api';
import { useCampuses } from '../lib/campuses';
import { getProgrammes, searchProgrammes, type Programme } from '../lib/community';
import {
  continuingYears, toPatch, validateProfile,
  type Me, type MemberTypeFull, type ProfileErrors, type ProfileInput, type StudentType,
} from '../lib/profile';

const studentTypes: { value: StudentType; label: string; hint: string }[] = [
  { value: 'fresher', label: 'Fresher', hint: 'First year' },
  { value: 'continuing', label: 'Continuing', hint: 'Year 2 or above' },
  { value: 'alumni', label: 'Alumni', hint: 'Graduated' },
];

function initial(me: Me): ProfileInput {
  return {
    name: me.name ?? '',
    memberType: (me.memberType ?? 'fresher') as MemberTypeFull,
    course: me.course ?? '',
    yearOfStudy: me.yearOfStudy,
    graduationYear: me.graduationYear,
    memberNumber: me.memberNumber ?? '',
    isUnder18: me.isUnder18,
  };
}

/**
 * Onboarding and edit-profile form (issue #7). Sends PATCH /api/me.
 * Staff (decided by their email domain) don't pick a member type, course or year.
 */
export function ProfileForm({ me, submitLabel, onSaved }: { me: Me; submitLabel: string; onSaved: (me: Me) => void }) {
  // The campus's registration number format, from GET /api/campuses (the server checks it too).
  const campuses = useCampuses();
  // The campus course list: everyone picks from it, so classmates land in the same class group.
  const [programmes, setProgrammes] = useState<Programme[] | null>(null);
  const [courseQuery, setCourseQuery] = useState('');
  const [picking, setPicking] = useState(false);
  useEffect(() => { getProgrammes().then((r) => setProgrammes(r.items)).catch(() => setProgrammes([])); }, []);
  const campus = campuses?.find((c) => c.slug === me.campus.slug);
  const regFormat = campus ? { pattern: campus.regNumberPattern ?? null, example: campus.regNumberExample ?? null } : null;
  const example = regFormat?.example;
  useEffect(() => {
    if (!me.memberNumberNeedsFix || !example) return;
    setErrors((e) => (e.memberNumber?.startsWith('This registration number isn’t in the right format')
      ? { ...e, memberNumber: `This registration number isn’t in the right format. It should look like ${example}, or leave it empty.` } : e));
  }, [me.memberNumberNeedsFix, example]);
  const staff = me.memberType === 'staff';
  const [p, setP] = useState<ProfileInput>(() => initial(me));
  const onList = (name: string) => programmes?.some((c) => c.name === name) ?? false;
  // A course typed before the list existed isn't kept: the member picks it again from the list.
  useEffect(() => {
    if (programmes?.length && p.course && !onList(p.course)) {
      setCourseQuery(p.course);
      setP((prev) => ({ ...prev, course: '' }));
      setPicking(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programmes]);
  const courseMatches = programmes ? searchProgrammes(programmes, courseQuery, 40) : [];
  const yearChoices = continuingYears(p.course, programmes);
  // An old reg number in the wrong format: point at the field straight away.
  const [errors, setErrors] = useState<ProfileErrors>(() => (me.memberNumberNeedsFix
    ? { memberNumber: 'This registration number isn’t in the right format. Correct it, or leave it empty.' } : {}));
  const [formError, setFormError] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const [disputeSent, setDisputeSent] = useState(false);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof ProfileInput>(key: K, value: ProfileInput[K]) => {
    setP((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    if (key === 'memberNumber') { setTaken(false); setDisputeSent(false); }
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const found = validateProfile(p, new Date(), regFormat, programmes);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      onSaved(await updateMe(toPatch(p)));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'member_number_taken') {
        setTaken(true);
        setErrors({ memberNumber: err.message });
      } else {
        setFormError(err instanceof ApiError ? err.message : 'Couldn’t save. Check your connection and try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function reportTaken() {
    try {
      await disputeMemberNumber(p.memberNumber, 'Reported from the profile form: number already used by another account.');
      setDisputeSent(true);
    } catch {
      setFormError('Couldn’t send the report. Try again.');
    }
  }

  const numberLabel = staff ? 'Staff number' : 'Registration number';
  const currentStudent = p.memberType === 'fresher' || p.memberType === 'continuing';

  return (
    <form className="auth-form" onSubmit={onSubmit} noValidate>
      <div className="field">
        <label htmlFor="name">Your name</label>
        <input id="name" className="input" autoComplete="name" value={p.name} maxLength={80}
          onChange={(e) => set('name', e.target.value)} aria-invalid={errors.name ? 'true' : 'false'} aria-describedby="name-msg" />
        {errors.name ? <span id="name-msg" className="error">{errors.name}</span>
          : <span id="name-msg" className="hint">Shown on your profile and posts.</span>}
      </div>

      {!staff && (
        <fieldset className="field choice-group">
          <legend>I am a</legend>
          <div className="choices">
            {studentTypes.map((t) => (
              <label key={t.value} className={`choice${p.memberType === t.value ? ' selected' : ''}`}>
                <input type="radio" name="memberType" value={t.value} checked={p.memberType === t.value}
                  onChange={() => set('memberType', t.value)} />
                <strong>{t.label}</strong>
                <span>{t.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {!staff && (
        <div className="field">
          <label htmlFor="course">Course</label>
          {p.course && !picking ? (
            <button type="button" id="course" className="input course-picked" onClick={() => { setPicking(true); setCourseQuery(''); }}
              aria-describedby="course-msg">
              <span>{p.course}</span><span className="linkish">Change</span>
            </button>
          ) : (
            <>
              <input id="course" className="input" type="search" value={courseQuery} maxLength={120}
                placeholder="Search courses, e.g. comp sci" autoComplete="off" enterKeyHint="search"
                onFocus={() => setPicking(true)} onChange={(e) => {
                  setCourseQuery(e.target.value); setPicking(true);
                  if (programmes?.length === 0) set('course', e.target.value);   // no list for this campus: type it
                }}
                aria-invalid={errors.course ? 'true' : 'false'} aria-describedby="course-msg" aria-controls="course-list" />
              {programmes === null && <span className="muted small" role="status">Loading courses…</span>}
              {programmes && programmes.length > 0 && (
                <ul id="course-list" className="course-suggest course-list" role="listbox" aria-label="Courses">
                  {courseMatches.length === 0 && <li className="muted course-none">No course matches. Try fewer words.</li>}
                  {courseMatches.map((c) => (
                    <li key={c.name}>
                      <button type="button" role="option" aria-selected={p.course === c.name} onClick={() => {
                        set('course', c.name);
                        if (p.yearOfStudy != null && !continuingYears(c.name, programmes).includes(p.yearOfStudy)) set('yearOfStudy', null);
                        setPicking(false); setCourseQuery('');
                      }}>
                        <span>{c.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {errors.course && <span id="course-msg" className="error">{errors.course}</span>}
        </div>
      )}

      {p.memberType === 'continuing' && (
        <div className="field">
          <label htmlFor="year">Year of study</label>
          <select id="year" className="input" value={p.yearOfStudy ?? ''} disabled={!p.course}
            onChange={(e) => set('yearOfStudy', e.target.value ? Number(e.target.value) : null)}
            aria-invalid={errors.yearOfStudy ? 'true' : 'false'}>
            <option value="">{p.course ? 'Choose…' : 'Choose your course first'}</option>
            {yearChoices.map((y) => <option key={y} value={y}>Year {y}</option>)}
          </select>
          {errors.yearOfStudy && <span className="error">{errors.yearOfStudy}</span>}
        </div>
      )}

      {p.memberType === 'alumni' && (
        <div className="field">
          <label htmlFor="grad">Year you graduated</label>
          <input id="grad" className="input" inputMode="numeric" maxLength={4} placeholder="e.g. 2024"
            value={p.graduationYear ?? ''} onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '');
              set('graduationYear', v ? Number(v) : null);
            }} aria-invalid={errors.graduationYear ? 'true' : 'false'} />
          {errors.graduationYear && <span className="error">{errors.graduationYear}</span>}
        </div>
      )}

      <div className="field">
        <label htmlFor="number">{numberLabel}{!staff && <span className="muted"> (optional)</span>}</label>
        <input id="number" className="input" autoCapitalize="characters" spellCheck={false} maxLength={40}
          placeholder={staff ? 'Your staff number' : regFormat?.example ? `e.g. ${regFormat.example}` : 'As on your student ID'}
          value={p.memberNumber} onChange={(e) => set('memberNumber', e.target.value)}
          aria-invalid={errors.memberNumber ? 'true' : 'false'} aria-describedby="number-msg" />
        {errors.memberNumber ? <span id="number-msg" className="error">{errors.memberNumber}</span>
          : <span id="number-msg" className="hint">Private: only you and the admins can see it.</span>}
        {taken && (disputeSent
          ? <span className="notice">Thanks. An admin will look into it and contact you.</span>
          : <button type="button" className="linkish" onClick={reportTaken}>This is my number. Report it.</button>)}
      </div>

      {currentStudent && (
        <fieldset className="field choice-group">
          <legend>Are you under 18?</legend>
          <div className="choices two">
            {[{ v: false, l: 'No, 18 or older' }, { v: true, l: 'Yes, under 18' }].map((o) => (
              <label key={String(o.v)} className={`choice${p.isUnder18 === o.v ? ' selected' : ''}`}>
                <input type="radio" name="under18" checked={p.isUnder18 === o.v} onChange={() => set('isUnder18', o.v)} />
                <strong>{o.l}</strong>
              </label>
            ))}
          </div>
          {errors.isUnder18 ? <span className="error">{errors.isUnder18}</span>
            : <span className="hint">Members under 18 get safer settings, such as no messages from strangers.</span>}
        </fieldset>
      )}

      {formError && <span className="error" role="alert">{formError}</span>}
      <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving…' : submitLabel}</button>
    </form>
  );
}
