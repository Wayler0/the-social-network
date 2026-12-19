import { Icon } from '../components/Icon';

/** Bottom bar Channels tab (team, 19 Dec 2026): shows "Coming soon" until channels are built after launch. */
export function ChannelsComingSoon() {
  return (
    <section className="empty reels-soon">
      <div className="soon-icon"><Icon name="channels" size={44} color="#fff" /></div>
      <span className="pill">COMING SOON</span>
      <h1>Channels</h1>
      <p>Updates from clubs, offices and student leaders, all in one place.</p>
    </section>
  );
}
