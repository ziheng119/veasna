// The "Connect another device" page (/connect): which kind of device is looking at it, and the
// links other devices on the clinic network should open.

export type DeviceKind = "mac" | "windows" | "ios" | "android";

// What the host's /health reports: its mDNS name and its address on this device's network.
// null on the online demo, where there is no clinic network.
export interface HostNetwork {
  name: string | null;
  addresses: string[];
}

// iPads ask for desktop sites and say "Macintosh"; only they have a touch screen.
export function detectDevice(userAgent: string, maxTouchPoints = 0): DeviceKind | null {
  if (/android/i.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/i.test(userAgent)) return "ios";
  if (/macintosh|mac os x/i.test(userAgent)) return maxTouchPoints > 1 ? "ios" : "mac";
  if (/windows/i.test(userAgent)) return "windows";
  return null;
}

export interface ConnectLinks {
  primary: string;
  fallbacks: string[];
}

// The link staff should open (the name when the host announces one) and the IP links to use when
// the name doesn't load. Uses the port this page was opened on, so a changed web app port carries.
export function connectLinks(
  page: { protocol: string; hostname: string; port: string },
  network: HostNetwork | null,
): ConnectLinks {
  const url = (host: string) => `${page.protocol}//${host}${page.port ? `:${page.port}` : ""}`;
  const ips = (network?.addresses ?? []).map(url);
  if (network?.name) return { primary: url(network.name), fallbacks: ips };
  if (ips.length) return { primary: ips[0], fallbacks: ips.slice(1) };
  return { primary: url(page.hostname), fallbacks: [] };
}

// Opens System Settings at Privacy & Security. Older macOS versions go on to the Local Network
// list; macOS 26 stops at Privacy & Security, so the steps say to click Local Network.
export const MAC_PRIVACY_SETTINGS_URL = "x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork";
