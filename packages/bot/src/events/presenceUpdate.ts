
import type { Presence } from 'discord.js';
import type { BotEvent } from '../types.js';
import { PromotionModule } from '../modules/promotion/PromotionModule.js';
import { swallow } from '../logger.js';

// Feeds presence changes (status, activities) to the promotion tracker, which
// watches for "promoting us" statuses.
const event: BotEvent = {
  name: 'presenceUpdate',
  async execute(_client: unknown, oldPresence: Presence | null, newPresence: Presence) {
    await PromotionModule.handlePresence(oldPresence, newPresence).catch(swallow);
  },
};

export default event;
