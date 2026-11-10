/* 10x Blocker learning server: which network a request comes from, for rate limiting only (never stored). */
'use strict';

function expandIPv6(ip) {
  const parts = ip.split('::');
  if (parts.length > 2 || ip.indexOf('.') >= 0) return null;
  const head = parts[0] ? parts[0].split(':') : [], tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const fill = parts.length === 2 ? 8 - head.length - tail.length : 0;
  const all = fill < 0 ? [] : head.concat(Array(fill).fill('0'), tail);
  return all.length === 8 && all.every((h) => /^[0-9a-f]{1,4}$/.test(h)) ? all.map((h) => h.padStart(4, '0')) : null;
}

// One person usually controls a whole IPv6 /64, so that is what gets counted. IPv4-mapped IPv6 counts as IPv4.
function addressKey(raw) {
  const ip = String(raw || '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const v4 = ip.match(/^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) return v4[1];
  const v6 = ip.indexOf(':') >= 0 ? expandIPv6(ip) : null;
  return v6 ? v6.slice(0, 4).join(':') + '::/64' : ip;
}

// Behind `hops` trusted reverse proxies: each proxy appends the address it saw to X-Forwarded-For, so everything a
// client could forge is on the left. The client is the entry `hops` places from the right. Without enough entries
// (someone reached the server without going through the proxy) the socket address is used.
function clientAddress(remoteAddress, xffHeader, hops) {
  let ip = remoteAddress || '';
  if (hops > 0) {
    const xff = String(xffHeader || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (xff.length >= hops) ip = xff[xff.length - hops];
  }
  return addressKey(ip);
}

module.exports = { addressKey, clientAddress, expandIPv6 };
