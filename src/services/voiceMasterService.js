import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    InviteTargetType,
    MessageFlags,
    PermissionFlagsBits,
    StringSelectMenuBuilder,
} from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { logger } from '../utils/logger.js';
import { getJoinToCreateConfig, saveJoinToCreateConfig } from '../utils/database.js';

const BUTTONS = [
    ['lock', '🔒', 'Lock the voice channel'],
    ['unlock', '🔓', 'Unlock the voice channel'],
    ['ghost', '👻', 'Ghost the voice channel'],
    ['reveal', '👁️', 'Reveal the voice channel'],
    ['claim', '👑', 'Claim the voice channel'],
    ['disconnect', '🔌', 'Disconnect a member'],
    ['activity', '🎮', 'Start an activity'],
    ['info', 'ℹ️', 'View channel information'],
    ['increase', '➕', 'Increase the user limit'],
    ['decrease', '➖', 'Decrease the user limit'],
];

// Discord's built-in activities. Some need the server to be boosted.
const ACTIVITIES = [
    ['Watch Together', '880218394199220334'],
    ['Chess in the Park', '832012774040141894'],
    ['Letter League', '879863686565621790'],
    ['Sketch Heads', '902271654783242291'],
];

export function buildVoicePanel() {
    const embed = createEmbed({
        title: 'VoiceMaster Interface',
        description:
            'Use the buttons below to control your voice channel.\n\n**Button Usage**\n' +
            BUTTONS.map(([, emoji, label]) => `${emoji} — ${label}`).join('\n'),
    });

    const buttons = BUTTONS.map(([action, emoji]) =>
        new ButtonBuilder().setCustomId(`vc:${action}`).setEmoji(emoji).setStyle(ButtonStyle.Secondary),
    );

    return {
        embeds: [embed],
        components: [
            new ActionRowBuilder().addComponents(buttons.slice(0, 5)),
            new ActionRowBuilder().addComponents(buttons.slice(5)),
        ],
    };
}

// Keeps the bot able to manage and delete a channel after it is locked or ghosted.
export function allowBotInChannel(channel) {
    return channel.permissionOverwrites.edit(channel.guild.members.me, {
        ViewChannel: true,
        Connect: true,
        ManageChannels: true,
    });
}

const say = (interaction, content) => interaction.editReply({ content, components: [], embeds: [] });

// The temporary channel the member is currently in, or null.
async function getContext(interaction, client) {
    const channel = interaction.member.voice?.channel;
    if (!channel) return null;

    const config = await getJoinToCreateConfig(client, interaction.guildId);
    const info = config.temporaryChannels?.[channel.id];
    return info ? { channel, config, info } : null;
}

export async function handleVoiceButton(interaction, client, action) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
        const context = await getContext(interaction, client);
        if (!context) {
            return await say(interaction, 'Join your own temporary voice channel first.');
        }

        const { channel, config, info } = context;
        const userId = interaction.user.id;
        const everyone = interaction.guild.id;

        if (action === 'info') {
            const overwrite = channel.permissionOverwrites.cache.get(everyone);
            return await interaction.editReply({
                embeds: [
                    createEmbed({
                        title: channel.name,
                        fields: [
                            { name: 'Owner', value: `<@${info.ownerId}>`, inline: true },
                            { name: 'Members', value: `${channel.members.size}`, inline: true },
                            { name: 'User limit', value: channel.userLimit ? `${channel.userLimit}` : 'Unlimited', inline: true },
                            { name: 'Locked', value: overwrite?.deny.has(PermissionFlagsBits.Connect) ? 'Yes' : 'No', inline: true },
                            { name: 'Ghosted', value: overwrite?.deny.has(PermissionFlagsBits.ViewChannel) ? 'Yes' : 'No', inline: true },
                            { name: 'Bitrate', value: `${channel.bitrate / 1000} kbps`, inline: true },
                            { name: 'Created', value: `<t:${Math.floor(info.createdAt / 1000)}:R>`, inline: true },
                        ],
                    }),
                ],
            });
        }

        if (action === 'claim') {
            if (info.ownerId === userId) return await say(interaction, 'You already own this channel.');
            if (channel.members.has(info.ownerId)) return await say(interaction, 'The owner is still in the channel.');

            const previousOwnerId = info.ownerId;
            await channel.permissionOverwrites.edit(userId, {
                ViewChannel: true,
                Connect: true,
                Speak: true,
                PrioritySpeaker: true,
                MoveMembers: true,
            });
            await channel.permissionOverwrites.delete(previousOwnerId).catch(() => {});
            config.temporaryChannels[channel.id].ownerId = userId;
            await saveJoinToCreateConfig(client, interaction.guildId, config);
            return await say(interaction, '👑 You now own this channel.');
        }

        if (info.ownerId !== userId) {
            return await say(interaction, 'Only the channel owner can do that.');
        }

        switch (action) {
            case 'lock':
                await allowBotInChannel(channel);
                await channel.permissionOverwrites.edit(everyone, { Connect: false });
                return await say(interaction, '🔒 Channel locked.');
            case 'unlock':
                await channel.permissionOverwrites.edit(everyone, { Connect: true });
                return await say(interaction, '🔓 Channel unlocked.');
            case 'ghost':
                await allowBotInChannel(channel);
                await channel.permissionOverwrites.edit(userId, { ViewChannel: true });
                await channel.permissionOverwrites.edit(everyone, { ViewChannel: false });
                return await say(interaction, '👻 Channel hidden.');
            case 'reveal':
                await channel.permissionOverwrites.edit(everyone, { ViewChannel: null });
                return await say(interaction, '👁️ Channel visible again.');
            case 'increase':
            case 'decrease': {
                const step = action === 'increase' ? 1 : -1;
                const limit = Math.max(0, Math.min(99, channel.userLimit + step));
                await channel.setUserLimit(limit);
                return await say(interaction, `User limit: ${limit || 'Unlimited'}.`);
            }
            case 'disconnect': {
                const others = channel.members.filter((member) => member.id !== userId).first(25);
                if (!others.length) return await say(interaction, 'There is nobody else to disconnect.');
                return await interaction.editReply({
                    content: 'Who do you want to disconnect?',
                    components: [
                        new ActionRowBuilder().addComponents(
                            new StringSelectMenuBuilder()
                                .setCustomId(`vc_kick:${channel.id}`)
                                .setPlaceholder('Pick a member')
                                .addOptions(others.map((member) => ({ label: member.displayName.slice(0, 100), value: member.id }))),
                        ),
                    ],
                });
            }
            case 'activity':
                return await interaction.editReply({
                    content: 'Which activity?',
                    components: [
                        new ActionRowBuilder().addComponents(
                            new StringSelectMenuBuilder()
                                .setCustomId(`vc_activity:${channel.id}`)
                                .setPlaceholder('Pick an activity')
                                .addOptions(ACTIVITIES.map(([label, value]) => ({ label, value }))),
                        ),
                    ],
                });
            default:
                return await say(interaction, 'This button is not available.');
        }
    } catch (error) {
        logger.error(`VoiceMaster button "${action}" failed:`, error);
        await say(interaction, "That didn't work. Check that I have Manage Channels, Manage Roles and Move Members.");
    }
}

export async function handleVoiceSelect(interaction, client, kind, channelId) {
    await interaction.deferUpdate();

    try {
        const context = await getContext(interaction, client);
        if (!context || context.channel.id !== channelId || context.info.ownerId !== interaction.user.id) {
            return await say(interaction, 'Only the channel owner can do that, from inside the channel.');
        }

        const { channel } = context;
        const value = interaction.values[0];

        if (kind === 'kick') {
            const member = channel.members.get(value);
            if (!member) return await say(interaction, 'That member already left.');
            await member.voice.disconnect('Disconnected by the channel owner');
            return await say(interaction, `🔌 Disconnected ${member}.`);
        }

        const invite = await channel.createInvite({
            targetType: InviteTargetType.EmbeddedApplication,
            targetApplication: value,
            maxAge: 3600,
        });
        return await say(interaction, `🎮 [Click to start the activity](${invite.url})`);
    } catch (error) {
        logger.error(`VoiceMaster ${kind} menu failed:`, error);
        await say(interaction, "That didn't work. Check my permissions, or try a different activity.");
    }
}
