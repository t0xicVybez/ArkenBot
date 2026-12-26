import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { BlockedAddressError, isPublicAddress, resolvePublicHost, safeRequest } from '../../packages/shared/src/net.js';
import { testRegex } from '../../packages/shared/src/regex.js';
import { javaPing } from '../../addons/gameservers/src/mcping.js';

afterEach(() => { delete process.env.OUTBOUND_ALLOW_HOSTS; });

describe('address check', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::',
  ])('treats %s as private', (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(['1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:4700::1111'])('treats %s as public', (ip) =>
    expect(isPublicAddress(ip)).toBe(true));

  it.each(['127.0.0.1', 'localhost', '2130706433', '0x7f000001', '127.1'])('refuses %s', async (host) => {
    await expect(resolvePublicHost(host)).rejects.toThrow(BlockedAddressError);
  });

  it('allows what the operator lists, and nothing more', async () => {
    process.env.OUTBOUND_ALLOW_HOSTS = '192.168.1.0/24, localhost';
    await expect(resolvePublicHost('192.168.1.7')).resolves.toBe('192.168.1.7');
    await expect(resolvePublicHost('localhost')).resolves.toMatch(/127\.0\.0\.1|::1/);
    await expect(resolvePublicHost('192.168.2.7')).rejects.toThrow(BlockedAddressError);
  });
});

describe('safeRequest', () => {
  let server: http.Server;
  let port: number;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/redirect') return void res.writeHead(302, { location: 'http://10.0.0.1/' }).end();
      if (req.url === '/big') return void res.end('x'.repeat(2000));
      res.end('hello');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => { server.close(); });

  it('refuses private targets by literal address and by name', async () => {
    await expect(safeRequest(`http://127.0.0.1:${port}/`)).rejects.toThrow(BlockedAddressError);
    await expect(safeRequest(`http://localhost:${port}/`)).rejects.toThrow(BlockedAddressError);
    await expect(safeRequest('http://[::1]/')).rejects.toThrow(BlockedAddressError);
    await expect(safeRequest('file:///etc/passwd')).rejects.toThrow('Only http');
  });

  it('checks redirect targets and caps the response size', async () => {
    process.env.OUTBOUND_ALLOW_HOSTS = '127.0.0.1';
    expect((await safeRequest(`http://127.0.0.1:${port}/`)).body.toString()).toBe('hello');
    await expect(safeRequest(`http://127.0.0.1:${port}/redirect`)).rejects.toThrow(BlockedAddressError);
    await expect(safeRequest(`http://127.0.0.1:${port}/big`, { maxBytes: 100 })).rejects.toThrow('too large');
  });
});

describe('regex time limit', () => {
  it('stops runaway backtracking and keeps normal patterns working', () => {
    const started = Date.now();
    expect(testRegex('^(a+)+$', '', `${'a'.repeat(40)}!`)).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(1000);
    expect(testRegex('hel+o(?= world)', 'i', 'HELLO world')).toBe('match');
    expect(testRegex('abc', '', 'xyz')).toBe('no-match');
    expect(testRegex('(', '', 'x')).toBe('invalid');
  });
});

describe('minecraft ping', () => {
  let server: Server;
  let received = Buffer.alloc(0);
  beforeAll(async () => {
    const json = Buffer.from(JSON.stringify({
      description: { text: '§aHello ', extra: [{ text: 'there' }] },
      version: { name: '1.21' },
      players: { online: 2, max: 20, sample: [{ name: 'Steve' }] },
    }));
    const varInt = (n: number) => (n < 128 ? [n] : [(n & 127) | 128, n >> 7]);
    const body = Buffer.from([0, ...varInt(json.length), ...json]);
    server = createServer((socket) => socket.once('data', (d) => {
      received = d;
      const out = Buffer.from([...varInt(body.length), ...body]);
      socket.write(out.subarray(0, 5));
      setTimeout(() => socket.write(out.subarray(5)), 20);
    }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  });
  afterAll(() => { server.close(); });

  it('sends the typed hostname and reads a split reply', async () => {
    const status = await javaPing('127.0.0.1', (server.address() as AddressInfo).port, 'play.example.com');
    expect(status).toMatchObject({ motd: 'Hello there', version: '1.21', online: 2, max: 20, sample: ['Steve'] });
    // Length, packet ID, protocol and name length take one byte each.
    expect(received.subarray(4, 4 + received[3]).toString()).toBe('play.example.com');
  });
});
