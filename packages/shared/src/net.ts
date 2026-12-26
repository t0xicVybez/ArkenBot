/**
 * Guards for connections to addresses that users or server admins typed in.
 * Server-only: import as `@arkenbot/shared/net`.
 *
 * Self-hosters can permit specific private targets with OUTBOUND_ALLOW_HOSTS, a
 * comma-separated list of hostnames, IP addresses or CIDR ranges.
 */
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

export class BlockedAddressError extends Error {
  constructor(host: string) {
    super(`Refusing to connect to ${host}: it is a private or reserved address`);
    this.name = 'BlockedAddressError';
  }
}

const reservedV4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) reservedV4.addSubnet(net, prefix, 'ipv4');

// For IPv6 only global unicast is allowed, minus the ranges that embed or tunnel IPv4.
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const reservedV6 = new BlockList();
for (const [net, prefix] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as const) {
  reservedV6.addSubnet(net, prefix, 'ipv6');
}

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !reservedV4.check(ip, 'ipv4');
  if (family === 6) return globalV6.check(ip, 'ipv6') && !reservedV6.check(ip, 'ipv6');
  return false;
}

function isAllowListed(host: string, ip: string): boolean {
  const entries = (process.env.OUTBOUND_ALLOW_HOSTS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return entries.some((entry) => {
    if (entry === host.toLowerCase() || entry === ip.toLowerCase()) return true;
    const [net, prefix] = entry.split('/');
    const family = isIP(net);
    if (!family || prefix === undefined || isIP(ip) !== family) return false;
    const bits = Number(prefix);
    if (!Number.isInteger(bits) || bits < 0 || bits > (family === 4 ? 32 : 128)) return false;
    const list = new BlockList();
    list.addSubnet(net, bits, family === 4 ? 'ipv4' : 'ipv6');
    return list.check(ip, family === 4 ? 'ipv4' : 'ipv6');
  });
}

/**
 * Resolves `host` and returns an address that is safe to connect to. Connect to
 * the returned address, not to `host`, so DNS cannot change the target in
 * between. Refuses the host if any of its addresses is private.
 */
export async function resolvePublicHost(host: string): Promise<string> {
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
  if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address) && !isAllowListed(host, a.address))) {
    throw new BlockedAddressError(host);
  }
  return (addresses.find((a) => a.family === 4) ?? addresses[0]).address;
}

/** Brackets IPv6 addresses for use in a URL or `host:port` string. */
export const hostForUrl = (ip: string): string => (isIP(ip) === 6 ? `[${ip}]` : ip);

export interface SafeRequestOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export interface SafeResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

const checkedLookup: LookupFunction = (hostname, options, callback) => {
  resolvePublicHost(hostname).then(
    (address) => {
      const family = isIP(address);
      if (options.all) callback(null, [{ address, family }]);
      else callback(null, address, family);
    },
    (err: NodeJS.ErrnoException) => callback(err, '', 4),
  );
};

/**
 * An HTTP(S) request to a user-supplied URL. Every hop is address-checked, the
 * response size is capped, and only GET follows redirects.
 */
export async function safeRequest(url: string, options: SafeRequestOptions = {}): Promise<SafeResponse> {
  const { method = 'GET', headers = {}, body, timeoutMs = 10_000, maxBytes = 5 * 1024 * 1024, maxRedirects = 5 } = options;
  const target = new URL(url);
  if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('Only http and https URLs are allowed');

  // Node skips `lookup` for literal addresses, so those are checked here.
  const host = target.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) await resolvePublicHost(host);

  const response = await new Promise<SafeResponse>((resolve, reject) => {
    const transport = target.protocol === 'https:' ? https : http;
    const req = transport.request(
      target,
      { method, headers, agent: false, lookup: checkedLookup, signal: AbortSignal.timeout(timeoutMs) },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size <= maxBytes) return void chunks.push(chunk);
          reject(new Error('Response is too large'));
          req.destroy();
        });
        res.on('error', reject);
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });

  const location = response.headers.location;
  if (method === 'GET' && location && [301, 302, 303, 307, 308].includes(response.status)) {
    if (maxRedirects === 0) throw new Error('Too many redirects');
    return safeRequest(new URL(location, target).href, { ...options, maxRedirects: maxRedirects - 1 });
  }
  return response;
}
