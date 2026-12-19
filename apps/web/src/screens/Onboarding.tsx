import { useRef } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ProfileForm } from '../components/ProfileForm';
import { useAuth } from '../lib/auth';
import { takeReturnTo } from '../lib/return-to';

/** Issue #7 — first-time profile, right after the code is verified. */
export function Onboarding() {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  // Set when saving: we navigate on ourselves, so the 'already complete' redirect must not race it.
  const leaving = useRef(false);
  if (!me) return <Navigate to="/welcome" replace />;
  if (me.profileComplete) return leaving.current ? null : <Navigate to="/" replace />;

  // Set up before the course list existed: their course is picked again from the list (migration 030).
  const fixingCourse = Boolean(me.courseNeedsFix && me.name);

  return (
    <main className="auth">
      <div className="auth-hero" style={{ paddingTop: 8 }}>
        {me.memberNumberNeedsFix ? <>
          <h1 className="screen-title">Update your registration number</h1>
          <p>The registration number on your account isn’t in the right format. Enter it exactly as it appears on your student ID, or clear the box (it’s optional), then tap Save.</p>
        </> : fixingCourse ? <>
          <h1 className="screen-title">Choose your course from the list</h1>
        </> : <>
          <h1 className="screen-title">Set up your profile</h1>
        </>}
      </div>
      <ProfileForm me={me} submitLabel={me.memberNumberNeedsFix || fixingCourse ? 'Save' : 'Finish'} onSaved={(m) => {
        const fixingNumber = me.memberNumberNeedsFix;
        leaving.current = true;
        setMe(m);
        // New members finish by following classmates and clubs; fixing a reg number just carries on.
        navigate(fixingNumber ? (takeReturnTo() ?? '/') : '/onboarding/follow', { replace: true });
      }} />
    </main>
  );
}
