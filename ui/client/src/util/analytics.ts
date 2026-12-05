// Anonymous platform statistics: one beacon per page load (once logged in) with three
// coarse enums.
// Nothing identifying is sent or stored, on the client or the server.

type Os = 'ios' | 'android' | 'windows' | 'macos' | 'linux' | 'other';

interface NavigatorExtras {
  userAgentData?: { platform: string };
  standalone?: boolean;
}

let reported = false;

function detectOs(): Os {
  const nav = navigator as Navigator & NavigatorExtras;
  const hint = `${nav.userAgentData?.platform ?? ''} ${nav.userAgent}`.toLowerCase();
  if (/iphone|ipad|ipod/.test(hint)) return 'ios';
  if (hint.includes('android')) return 'android';
  if (hint.includes('windows')) return 'windows';
  if (hint.includes('mac')) {
    // iPadOS reports itself as a Mac
    return nav.maxTouchPoints > 1 ? 'ios' : 'macos';
  }
  if (/linux|cros/.test(hint)) return 'linux';
  return 'other';
}

export function reportVisit(mobile: boolean) {
  if (reported || navigator.webdriver || typeof navigator.sendBeacon !== 'function') return;
  reported = true;
  const nav = navigator as Navigator & NavigatorExtras;
  const pwa = window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true;
  navigator.sendBeacon(
    '/api/stats/visit',
    JSON.stringify({
      os: detectOs(),
      layout: mobile ? 'mobile' : 'desktop',
      mode: pwa ? 'pwa' : 'browser',
    }),
  );
}
