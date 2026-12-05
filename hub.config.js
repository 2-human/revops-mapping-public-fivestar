/* Five Star CRM design hub: the thin config (library/features/hub-chassis 1.6.0). Identity, tokens, labels, file lists and
 * storage prefix, nothing else. Navigation, text and figures are in data/; layout is in views.js; the rest of the look is in
 * skin.css. This file is public: it names no system and no person.
 *
 * The one ordered file list: locally the chassis loads data, then views, as files; on the public mirror
 * tools/fivestar-hub/publish.sh encrypts exactly data + views into data/bundle.enc and chassis/gate-key.js runs them from
 * there. `after` files (the answers store and the assistant) are public page code: they hold no data. */
window.HUB_CONFIG = {
  id: 'fivestar-hub',
  title: 'Five Star · CRM Design Hub',
  lang: 'en',
  locale: 'en-US',
  currency: 'USD',
  home: '/overview',
  brand: { name: 'Five Star', sub: 'CRM Design Hub', logo: '<i class="star" aria-hidden="true">★</i>',
    favicon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>★</text></svg>" },
  fonts: { body: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif' },
  tokens: {
    accent: '#1f6feb',      /* primary-deep */
    bg: '#ffffff',          /* surface-base */
    soft: '#f7f9fb',        /* surface-tint: table heads, hover rows */
    line: '#e2e7ec',        /* rule */
    ink: '#0f1720',         /* text-default */
    mute: '#5c6b7a',        /* text-soft */
    head: '#0f1720',        /* neutral-deep */
    accentSoft: '#e8f0fe',
    ok: '#0f7b4f', okBg: '#e6f4ee', warn: '#9a6700', warnBg: '#fff4d6', bad: '#b42318', badBg: '#fdeceb',
    s1: '#1f6feb', s2: '#b42318', s3: '#0f7b4f', s4: '#b8730a', s5: '#8250df'
  },
  chips: [{ text: 'Working draft' }],
  storage: { prefix: 'fs-hub' },
  skin: 'skin.css?v=ad45cc48ec',
  modules: ['group-filter', 'charts', 'page-trail'],
  data: ['data/pages.js', 'data/entities.js', 'data/topics.js', 'data/org.js', 'data/board.js', 'data/design.js', 'data/portal.js', 'data/review.js', 'data/inventory.js', 'data/landing.js', 'data/keywords.js', 'data/sitemap.js', 'data/newsletter.js', 'data/cluster.js', 'data/hub.js'],
  views: ['views.js'],
  /* the answers store (Firestore hubs/fivestar/answers + notes) and the hub assistant (tools/fivestar-assistant): on the
   * published hub the assistant talks to Cloud Run and answers signed-in accounts only; on a local preview, 127.0.0.1:8790 */
  after: ['store.js?v=7bee00fd86', 'assistant.config.js?v=5767f1d594', 'assistant.js?v=7ad6280091', 'users.js?v=78b6a32e9d', 'content.js?v=7419404ceb'],
  gate: { scripts: ['firebase-config.js?v=2d9c421767', 'chassis/gate-store.js?v=b78bd1ad9e'], keyDoc: 'hubs/fivestar/meta/gate', roles: ['admin', 'team', 'client'] },
  labels: {
    /* the sign-in gate (chassis/gate-key.js): the only words a signed-out visitor sees, so they live here, not in the bundle */
    gateTitle: 'CRM Design Hub',
    gatePrompt: 'Five Star · sign in with your work email. We send you a link that opens the hub.',
    gateEmail: 'Work email',
    gateSend: 'Email me a sign-in link',
    gateSending: 'Sending…',
    gateSent: 'Check your inbox for a sign-in link and open it in this browser. It comes from the sign-in service, so look in spam if it is not there.',
    gateNotListed: 'That address is not on the account list.',
    gateSendFailed: 'The link could not be sent. Try again.',
    gateLinkFailed: 'That sign-in link did not work. It may have expired or been used already. Ask for a new one.',
    gateNoAccess: '{email} is signed in, but this account does not have access to the hub.',
    gateSignOut: 'Sign out',
    gateOpenFailed: 'The hub could not be opened. Reload the page, or sign out and in again.',
    gateUnavailable: 'The hub is not available right now.',
    gateConfirmEmail: 'Confirm your email address to finish signing in',
    gateSignedIn: 'Signed in as {email}',
    /* the question drawer's answer tab (views.js, store.js): answers are given in the assistant */
    qaTab: 'Answer',
    qaNone: 'No answer yet. Open the assistant (bottom right) and tell it your answer; it saves it here after you confirm.',
    qaBy: 'Saved by {name} on {date}',
    qaAnswered: 'Answer saved',
    qaFiles: 'Files',
    /* chassis words that differ from its defaults */
    groupFilter: 'Filter by brand'
  }
};
