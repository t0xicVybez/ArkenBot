/**
 * Welcome and goodbye messages, plus auto-roles. On join, posts the configured
 * welcome message (templates like {user}/{server} filled by formatTemplate) and
 * assigns any join roles; on leave, posts the goodbye message.
 */
import { type Guild, type GuildMember, EmbedBuilder, type TextChannel } from 'discord.js';
import { notifyActionFailure } from '../../utils/permissionAlert.js';
import { prisma } from '../../database.js';
import { formatTemplate } from '@arkenbot/shared';
import { swallow} from '../../logger.js';
import { t, resolveUserLocale } from '../../i18n/index.js';
import { sendUserDM } from '../../utils/dm.js';

export class WelcomeModule {
  static async handleJoin(guild: Guild, member: GuildMember): Promise<void> {
    const config = await prisma.welcomeConfig.findUnique({ where: { guildId: guild.id } });
    if (!config?.welcomeEnabled) return;

    const loc = await resolveUserLocale({ user: { id: '' }, guildId: guild.id, guildLocale: guild.preferredLocale });

    const variables = {
      user: `@${member.displayName}`,
      username: member.user.username,
      server: guild.name,
      memberCount: guild.memberCount,
      userId: member.id,
    };

    const message = formatTemplate(config.welcomeMessage, variables);

    if (config.welcomeChannelId) {
      const channel = guild.channels.cache.get(config.welcomeChannelId);
      if (channel?.isTextBased()) {
        const textChannel = channel as TextChannel;

        if (config.welcomeEmbed) {
          const accountAgeDays = Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000);
          const accountAge = accountAgeDays >= 365
            ? `${Math.floor(accountAgeDays / 365)}y ${Math.floor((accountAgeDays % 365) / 30)}mo`
            : `${accountAgeDays}d`;

          const embed = new EmbedBuilder()
            .setColor(config.welcomeColor as `#${string}`)
            .setAuthor({
              name: member.user.username,
              iconURL: member.user.displayAvatarURL({ size: 64 }),
            })
            .setTitle(t('welcome.title', loc, { server: guild.name }))
            .setDescription(message)
            .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
            .addFields(
              { name: t('welcome.accountAge', loc), value: accountAge, inline: true },
              { name: t('welcome.memberCount', loc), value: `#${guild.memberCount}`, inline: true },
            )
            .setFooter({ text: `ID: ${member.id}`, iconURL: guild.iconURL() ?? undefined })
            .setTimestamp();

          await textChannel.send({ content: `<@${member.id}>`, embeds: [embed] }).catch(swallow);
        } else {
          await textChannel.send({ content: message }).catch(swallow);
        }
      }
    }

    if (config.welcomeDMEnabled && config.welcomeDMMessage) {
      const dmMessage = formatTemplate(config.welcomeDMMessage, variables);
      await sendUserDM(guild.id, member.user, { content: dmMessage }).catch(swallow);
    }

    const settings = await prisma.guildSettings.findUnique({ where: { guildId: guild.id } });
    if (settings?.autoRoleId) {
      const role = guild.roles.cache.get(settings.autoRoleId);
      if (role && role.editable) {
        await member.roles.add(role, 'Auto-role on join').catch((e) => notifyActionFailure(guild, { action: 'autoRole', error: e, requiredPermission: 'Manage Roles', target: member.toString() }));
      }
    }
  }

  static async sendTest(guild: Guild, member: GuildMember): Promise<void> {
    const config = await prisma.welcomeConfig.findUnique({ where: { guildId: guild.id } });
    if (!config?.welcomeChannelId) return;
    const channel = guild.channels.cache.get(config.welcomeChannelId);
    if (!channel?.isTextBased()) return;
    const textChannel = channel as TextChannel;

    const loc = await resolveUserLocale({ user: { id: '' }, guildId: guild.id, guildLocale: guild.preferredLocale });
    const variables = {
      user: `@${member.displayName}`,
      username: member.user.username,
      server: guild.name,
      memberCount: guild.memberCount,
      userId: member.id,
    };
    const message = formatTemplate(config.welcomeMessage, variables);
    const prefix = t('welcome.testPrefix', loc);

    if (config.welcomeEmbed) {
      const accountAgeDays = Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000);
      const accountAge = accountAgeDays >= 365
        ? `${Math.floor(accountAgeDays / 365)}y ${Math.floor((accountAgeDays % 365) / 30)}mo`
        : `${accountAgeDays}d`;
      const embed = new EmbedBuilder()
        .setColor(config.welcomeColor as `#${string}`)
        .setAuthor({ name: member.user.username, iconURL: member.user.displayAvatarURL({ size: 64 }) })
        .setTitle(t('welcome.title', loc, { server: guild.name }))
        .setDescription(message)
        .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
        .addFields(
          { name: t('welcome.accountAge', loc), value: accountAge, inline: true },
          { name: t('welcome.memberCount', loc), value: `#${guild.memberCount}`, inline: true },
        )
        .setFooter({ text: `ID: ${member.id}`, iconURL: guild.iconURL() ?? undefined })
        .setTimestamp();
      await textChannel.send({ content: prefix, embeds: [embed] }).catch(swallow);
    } else {
      // Clamp to Discord's 2000-char message limit so an over-long welcome
      // template sends (truncated) instead of silently failing the send.
      await textChannel.send({ content: `${prefix}\n${message}`.slice(0, 2000) }).catch(swallow);
    }
  }

  static async handleLeave(guild: Guild, member: GuildMember): Promise<void> {
    const config = await prisma.welcomeConfig.findUnique({ where: { guildId: guild.id } });
    if (!config?.leaveEnabled || !config.leaveChannelId) return;

    const channel = guild.channels.cache.get(config.leaveChannelId);
    if (!channel?.isTextBased()) return;

    const message = formatTemplate(config.leaveMessage, {
      user: member.user.tag,
      username: member.user.username,
      server: guild.name,
      memberCount: guild.memberCount,
      userId: member.id,
    });

    const leaveEmbed = new EmbedBuilder()
      .setColor('#ED4245')
      .setAuthor({
        name: member.user.username,
        iconURL: member.user.displayAvatarURL({ size: 64 }),
      })
      .setDescription(message)
      .setFooter({ text: `ID: ${member.id}`, iconURL: guild.iconURL() ?? undefined })
      .setTimestamp();

    await (channel as TextChannel).send({ embeds: [leaveEmbed] }).catch(swallow);
  }
}
