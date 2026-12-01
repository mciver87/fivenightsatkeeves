/**
 * Online-Ready Networking Helpers
 *
 * Detects whether the game is running on a public online server vs a local home LAN,
 * formats the connection badge accordingly, and handles optional owner PIN headers
 * when deployed to the public internet.
 */

export function isLocalNetworkHost(hostname = window.location.hostname) {
  if (!hostname) return true;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return true;
  if (hostname.endsWith('.local') || hostname.endsWith('.lan')) return true;
  // Private RFC1918 IPv4 ranges
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname)) return true;
  return false;
}

export function getServerModeBadge() {
  if (isLocalNetworkHost()) {
    return {
      text: '📡 LAN SERVER: friends on your network can join',
      color: '#33cc66',
    };
  }
  return {
    text: '🌐 ONLINE SERVER: ready for public & friends multiplayer',
    color: '#44ddff',
  };
}

export function getWsUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
  return proto + window.location.host + '/lan-ws';
}

/**
 * Optional Owner PIN storage for public online servers that set OWNER_PIN env var.
 * On a local LAN without OWNER_PIN set, this is completely unused and invisible.
 */
export function getOwnerPinQuery() {
  try {
    const pin = sessionStorage.getItem('keevys_owner_pin') || '';
    return pin ? '&pin=' + encodeURIComponent(pin) : '';
  } catch {
    return '';
  }
}

export function promptOwnerPinIfNeeded(response) {
  if (response && response.status === 403) {
    const pin = window.prompt('🔐 Enter the Owner PIN for this online server:');
    if (pin) {
      try {
        sessionStorage.setItem('keevys_owner_pin', pin.trim());
      } catch {}
      return true;
    }
  }
  return false;
}
