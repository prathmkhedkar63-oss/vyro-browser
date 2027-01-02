/**
 * VYRO-X DNS-resolution-time SSRF Guard (beats Obscura's obscura-ssrf in pure TypeScript).
 * Rejects non-HTTP(S) schemes and private/loopback/link-local/CGNAT/reserved IPv4 & IPv6 targets
 * unless `allowPrivate` is explicitly enabled.
 */
import dns from 'node:dns/promises';
import net from 'node:net';

export interface SsrfOptions {
  allowPrivate?: boolean;
}

export function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIPv4(tail)) return isPrivateIp(tail);
    return true;
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique Local Address
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true; // Link-local
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

export async function assertPublicUrl(rawUrl: string, options: SsrfOptions = {}): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`INVALID_URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`DISALLOWED_SCHEME: ${parsed.protocol}`);
  }
  if (options.allowPrivate) return parsed;

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error(`SSRF_BLOCKED_HOST: ${host}`);
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error(`SSRF_BLOCKED_IP: ${host}`);
    return parsed;
  }

  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length) throw new Error(`DNS_LOOKUP_EMPTY: ${host}`);
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error(`SSRF_BLOCKED_RESOLVED_IP: ${host} -> ${rec.address}`);
    }
  }
  return parsed;
}
