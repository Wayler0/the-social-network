import { useEffect, useLayoutEffect, useRef } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { Placeholder } from './components/Placeholder';
import { useAuth } from './lib/auth';
import { APP_NAME } from './config';
import { rememberReturnTo } from './lib/return-to';
import { EditProfile } from './screens/EditProfile';
import { Home } from './screens/Home';
import { Admin } from './screens/Admin';
import { Ask, AskQuestion } from './screens/Ask';
import { Compose } from './screens/Compose';
import { EventDetail } from './screens/EventDetail';
import { EventForm } from './screens/EventForm';
import { Events } from './screens/Events';
import { Channels } from './screens/Channels';
import { ChannelPage } from './screens/ChannelPage';
import { AgreeTerms } from './screens/AgreeTerms';
import { Search } from './screens/Search';
import { Help } from './screens/Help';
import { Emergency } from './screens/Emergency';
import { PersonalEmail } from './screens/PersonalEmail';
import { GroupPage } from './screens/GroupPage';
import { GroupNew, Groups } from './screens/Groups';
import { Today } from './screens/Today';
import { Notifications } from './screens/Notifications';
import { NotificationSettings } from './screens/NotificationSettings';
import { BlockedMembers } from './screens/BlockedMembers';
import { Onboarding } from './screens/Onboarding';
import { PostDetail } from './screens/PostDetail';
import { FollowList } from './screens/FollowList';
import { FollowSuggestions } from './screens/FollowSuggestions';
import { Profile } from './screens/Profile';
import { ProfilePosts } from './screens/ProfilePosts';
import { UserProfile } from './screens/UserProfile';
import { ReelsComingSoon } from './screens/ReelsComingSoon';
import { AccountSettings, AppearanceSettings, HelpSettings, PrivacySettings, Settings } from './screens/Settings';
import { PrivacyPolicy, Terms } from './screens/Legal';
import { StoryNew } from './screens/StoryNew';
import { StoryPage } from './screens/StoryPage';
import { SignUp } from './screens/SignUp';
import { VerifyCode } from './screens/VerifyCode';

function Splash() {
  return <div className="splash" role="status" aria-label="Loading" />;
}

/** Signed in with a finished profile; otherwise send to sign-in or onboarding. */
/** The server couldn't be reached. You are NOT signed out: keep the session and try again. */
function Unreachable() {
  const { retryNow } = useAuth();
  return (
    <main className="empty" style={{ minHeight: '100dvh' }}>
      <h1>Can’t reach {APP_NAME}</h1>
      <p>Check your data or Wi-Fi. You’re still signed in; we’ll keep trying.</p>
      <button type="button" className="btn" style={{ maxWidth: 220 }} onClick={retryNow}>Try again</button>
    </main>
  );
}

function RequireAuth() {
  const { status, me } = useAuth();
  const { pathname, search } = useLocation();
  if (status === 'loading') return <Splash />;
  if (status === 'unreachable') return <Unreachable />;
  if (status === 'signedOut' || !me) {
    rememberReturnTo(pathname + search); // e.g. a shared post link: go there after sign-in
    return <Navigate to="/welcome" replace />;
  }
  if (!me.termsAcceptedAt) return <AgreeTerms />;
  if (!me.profileComplete && pathname !== '/onboarding') return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}

function GuestOnly() {
  const { status } = useAuth();
  if (status === 'loading') return <Splash />;
  if (status === 'unreachable') return <Unreachable />;
  return status === 'signedIn' ? <Navigate to="/" replace /> : <Outlet />;
}

/** Where each history entry was scrolled to, so Back returns to the same spot. Memory only. */
const scrollByEntry = new Map<string, number>();

/**
 * A new screen opens at the top; Back (or Forward) returns to the exact spot you left (team,
 * 19 Dec 2026). Lists load after the screen appears, so the scroll is put back as the page grows,
 * for up to 3 seconds or until you touch the screen. Home keeps its own place (lib/feed-store).
 */
function ScrollRestoration() {
  const { pathname, key } = useLocation();
  const navType = useNavigationType();
  const lastPath = useRef(pathname);

  useEffect(() => { if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'; }, []);

  // Remember this entry's scroll as you scroll.
  useEffect(() => {
    if (pathname === '/') return;
    let frame = 0;
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; scrollByEntry.set(key, window.scrollY); }); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, [key, pathname]);

  useLayoutEffect(() => {
    const samePage = lastPath.current === pathname;
    lastPath.current = pathname;
    if (pathname === '/') return;
    if (navType !== 'POP') {
      if (!samePage) window.scrollTo(0, 0); // switching a tab on the same screen keeps your place
      return;
    }
    const target = scrollByEntry.get(key) ?? 0;
    let stopped = false;
    const stop = () => { stopped = true; };
    const events = ['touchstart', 'wheel', 'keydown', 'mousedown'] as const;
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    // Keep putting it back while the page is still growing (a list loading, counts arriving
    // above it), and stop once it has held still for half a second.
    const started = Date.now();
    let steadySince = 0;
    let lastHeight = -1;
    let timer = 0;
    const put = () => {
      if (stopped) return;
      if (Math.abs(window.scrollY - target) > 1) window.scrollTo(0, target);
      const height = document.documentElement.scrollHeight;
      const there = Math.abs(window.scrollY - target) <= 1;
      if (!there || height !== lastHeight) steadySince = Date.now();
      lastHeight = height;
      if (Date.now() - started < 3000 && Date.now() - steadySince < 500) timer = window.setTimeout(put, 50);
    };
    put();
    return () => {
      stopped = true; window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, stop));
    };
  }, [key, pathname, navType]);
  return null;
}

export function App() {
  return (
    <>
    <ScrollRestoration />
    <Routes>
      {/* Public: readable before signing in (linked from sign-up). */}
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/help" element={<Help />} />
      <Route element={<GuestOnly />}>
        <Route path="/welcome" element={<SignUp />} />
        <Route path="/verify" element={<VerifyCode />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/onboarding/follow" element={<div className="shell"><FollowSuggestions onboarding /></div>} />
        {/* Full-screen pages without the bottom nav, still in the one-column frame. */}
        <Route element={<div className="shell"><Outlet /></div>}>
          <Route path="/profile/edit" element={<EditProfile />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/settings/account" element={<AccountSettings />} />
          <Route path="/settings/appearance" element={<AppearanceSettings />} />
          <Route path="/settings/privacy" element={<PrivacySettings />} />
          <Route path="/settings/help" element={<HelpSettings />} />
          <Route path="/settings/notifications" element={<NotificationSettings />} />
          <Route path="/settings/blocked" element={<BlockedMembers />} />
          <Route path="/create" element={<Compose />} />
          <Route path="/story/new" element={<StoryNew />} />
          <Route path="/story/:id" element={<StoryPage />} />
          <Route path="/people" element={<FollowSuggestions />} />
          <Route path="/search" element={<Search />} />
          <Route path="/emergency" element={<Emergency />} />
          <Route path="/settings/personal-email" element={<PersonalEmail />} />
          <Route path="/post/:id" element={<PostDetail />} />
          <Route path="/groups/new" element={<GroupNew />} />
          <Route path="/groups/:id" element={<GroupPage />} />
          <Route path="/channels/:id" element={<ChannelPage />} />
          <Route path="/ask/:id" element={<AskQuestion />} />
          <Route path="/events/new" element={<EventForm />} />
          <Route path="/events/:id" element={<EventDetail />} />
          <Route path="/events/:id/edit" element={<EventForm />} />
          <Route path="/admin" element={<Admin />} />
        </Route>
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="discover" element={<Navigate to="/search" replace />} />
          <Route path="channels" element={<Channels />} />
          <Route path="groups" element={<Groups />} />
          <Route path="ask" element={<Ask />} />
          <Route path="events" element={<Events />} />
          <Route path="today" element={<Today />} />
          <Route path="reels" element={<ReelsComingSoon />} />
          <Route path="profile" element={<Profile />} />
          <Route path="profile/posts" element={<ProfilePosts which="mine" />} />
          <Route path="profile/saved" element={<ProfilePosts which="saved" />} />
          <Route path="profile/followers" element={<FollowList which="followers" />} />
          <Route path="profile/following" element={<FollowList which="following" />} />
          <Route path="u/:id" element={<UserProfile />} />
          <Route path="u/:id/posts" element={<ProfilePosts which="user" />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="messages" element={<Placeholder title="Messages" text="End-to-end encrypted chat arrives in v0.2." />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
