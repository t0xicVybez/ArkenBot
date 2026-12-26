/* eslint-disable @typescript-eslint/no-explicit-any -- hand-written fakes */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  handlers: {} as Record<string, (channel: string, message: string) => void>,
  staff: false,
  guilds: [] as { id: string; permissions: string; owner?: boolean }[],
}));

vi.mock('../../packages/api/src/redis.js', () => ({
  sub: { subscribe: async () => {}, on: (e: string, h: any) => { state.handlers[e] = h; } },
  pub: {},
  redis: {},
}));
vi.mock('../../packages/api/src/config.js', () => ({ config: { cookie: { name: 'sid' } } }));
vi.mock('../../packages/api/src/logger.js', () => ({ logger: { debug() {}, error() {} } }));
vi.mock('../../packages/api/src/services/SessionService.js', () => ({
  SessionService: { resolve: async () => ({ userId: 'u1', sessionId: 's1' }) },
}));
vi.mock('../../packages/api/src/services/AuthService.js', () => ({
  AuthService: { getValidAccessToken: async () => 'token' },
}));
vi.mock('../../packages/api/src/utils/userGuilds.js', () => ({ getUserGuilds: async () => state.guilds }));
vi.mock('../../packages/api/src/database.js', () => ({
  prisma: {
    portalUser: { findUnique: async () => ({ id: 'u1', username: 'u', isStaff: state.staff, isBotOwner: false }) },
    userSession: { findUnique: async () => ({ revokedAt: null, expiresAt: new Date(Date.now() + 1e9) }) },
  },
}));

const { setupWebSocket } = await import('../../packages/api/src/websocket/gateway.js');

async function connect() {
  let route!: (socket: any, request: any) => Promise<void>;
  await setupWebSocket({ get: (_p: string, _o: object, h: typeof route) => { route = h; } } as any);
  const on: Record<string, (arg?: any) => any> = {};
  const received: any[] = [];
  const socket = {
    readyState: 1,
    send: (m: string) => received.push(JSON.parse(m)),
    close() { on.close?.(); },
    on: (e: string, h: any) => { on[e] = h; },
  };
  await route(socket, { cookies: { sid: 'x' } });
  return {
    received,
    subscribe: (guildIds: unknown) => on.message({ toString: () => JSON.stringify({ type: 'subscribe:guilds', guildIds }) }),
    event: (guildId: string) => state.handlers.message('api:ws:broadcast', JSON.stringify({ type: 't', guildId })),
    close: () => socket.close(),
  };
}

describe('live-update socket', () => {
  beforeEach(() => {
    state.staff = false;
    state.guilds = [
      { id: 'managed', permissions: '32' },
      { id: 'member-only', permissions: '2048' },
    ];
  });

  it('delivers events only for servers the user manages', async () => {
    const c = await connect();
    await c.subscribe(['managed', 'member-only', 'stranger']);
    expect(c.received.at(-1)).toEqual({ type: 'subscribed', guildIds: ['managed'] });
    c.event('stranger');
    c.event('member-only');
    c.event('managed');
    expect(c.received.filter((m) => m.type === 't').map((m) => m.guildId)).toEqual(['managed']);
    c.close();
  });

  it('drops a server once the permission is removed', async () => {
    vi.useFakeTimers();
    const c = await connect();
    await c.subscribe(['managed']);
    state.guilds = [];
    await vi.advanceTimersByTimeAsync(60_000);
    c.event('managed');
    expect(c.received.some((m) => m.type === 't')).toBe(false);
    c.close();
    vi.useRealTimers();
  });
});
