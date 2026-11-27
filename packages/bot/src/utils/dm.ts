/**
 * Single chokepoint for every direct message the bot sends to a guild member.
 *
 * `GuildSettings.userDmsEnabled` is a hard per-guild override: when false, no
 * DM goes out for that guild at all, regardless of any other feature's own
 * opt-in (e.g. `WelcomeConfig.welcomeDMEnabled`). Does not cover top.gg
 * vote-reminder DMs (bot-wide, cross-guild, no guild to check this against).
 * Callers keep their existing try/catch around this call for delivery
 * failures (closed DMs, etc.) — this helper only decides whether to attempt
 * the send.
 */
import type { User, GuildMember, MessageCreateOptions, MessagePayload } from 'discord.js';
import { getGuildSettings } from './settings.js';

export async function isUserDmsEnabled(guildId: string): Promise<boolean> {
  const settings = await getGuildSettings(guildId);
  return settings?.userDmsEnabled !== false;
}

export async function sendUserDM(
  guildId: string,
  target: User | GuildMember,
  payload: string | MessagePayload | MessageCreateOptions,
): Promise<boolean> {
  if (!(await isUserDmsEnabled(guildId))) return false;
  await target.send(payload);
  return true;
}
