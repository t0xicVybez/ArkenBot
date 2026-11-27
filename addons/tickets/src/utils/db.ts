/**
 * db helpers for the tickets addon.
 */
export interface TicketDb {
  addonTicket: {
    upsert(args: unknown): Promise<unknown>;
    findUnique(args: unknown): Promise<unknown>;
    findMany(args: unknown): Promise<unknown[]>;
    deleteMany(args: unknown): Promise<unknown>;
    count(args?: unknown): Promise<number>;
  };
  addonTicketMessage: {
    create(args: unknown): Promise<unknown>;
    createMany(args: unknown): Promise<unknown>;
    findMany(args: unknown): Promise<unknown[]>;
    deleteMany(args: unknown): Promise<unknown>;
  };
  // Core guild settings, read-only here — the tickets addon doesn't own this
  // model, it just needs to see the global `userDmsEnabled` kill-switch.
  guildSettings: {
    findUnique(args: unknown): Promise<{ userDmsEnabled?: boolean } | null>;
  };
}

let _db: TicketDb | null = null;

export function setTicketDb(db: TicketDb): void {
  _db = db;
}

export function getTicketDb(): TicketDb {
  if (!_db) throw new Error('Ticket DB not initialised — setTicketDb() was never called.');
  return _db;
}

export function hasTicketDb(): boolean {
  return _db !== null;
}

// Hard per-guild override shared with the core bot (`GuildSettings.userDmsEnabled`,
// see packages/bot/src/utils/dm.ts): when false, no DM goes out for that guild at
// all, including ticket transcripts and staff-assignment briefs.
export async function isUserDmsEnabled(guildId: string): Promise<boolean> {
  const settings = await getTicketDb().guildSettings.findUnique({ where: { guildId } });
  return settings?.userDmsEnabled !== false;
}
