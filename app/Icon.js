// Material Symbols Rounded (Apache 2.0), tinted via CSS mask so it follows the text color in both themes
const files = { pickleball: 'pickleball', basketball: 'sports_basketball', bell: 'notifications', 'bell-off': 'notifications_off', send: 'send', logout: 'logout', refresh: 'refresh', menu: 'menu', calendar: 'calendar', wallet: 'wallet', tune: 'tune', edit: 'edit', cancel: 'event_busy' };

export default function Icon({ name }) {
  return <i className="ico" style={{ '--i': `url(/icons/${files[name]}.svg)` }} aria-hidden="true" />;
}
