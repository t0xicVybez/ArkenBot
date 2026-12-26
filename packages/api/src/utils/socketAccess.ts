/**
 * Decides which servers a dashboard socket may receive events for, using the
 * same Manage Server rule as the REST routes.
 */
import { AuthService } from '../services/AuthService.js';
import { canManageGuild } from './guildAccess.js';
import { getUserGuilds } from './userGuilds.js';

const MAX_SUBSCRIPTIONS = 200;

/** Filters the requested IDs down to permitted ones. Fails closed. */
export async function allowedGuildIds(userId: string, requested: unknown, isStaff: boolean): Promise<Set<string>> {
  if (!Array.isArray(requested)) return new Set();
  const ids = requested.filter((id): id is string => typeof id === 'string').slice(0, MAX_SUBSCRIPTIONS);
  if (!ids.length) return new Set();
  if (isStaff) return new Set(ids);

  try {
    const token = await AuthService.getValidAccessToken(userId);
    if (!token) return new Set();
    const managed = new Set(
      (await getUserGuilds(userId, token))
        .filter((g) => canManageGuild(g.permissions, g.owner === true))
        .map((g) => g.id),
    );
    return new Set(ids.filter((id) => managed.has(id)));
  } catch {
    return new Set();
  }
}
