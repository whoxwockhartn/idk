import { SlashCommandBuilder } from 'discord.js';

export default {
  category: 'Tools',
  slashOnly: true,
  data: new SlashCommandBuilder().setName('cs').setDescription('Clear the saved snipe for this channel'),
  async execute(interaction, config, client) {
    const existed = client.snipes?.delete(interaction.channelId) || false;
    await interaction.reply({ content: existed ? 'Cleared the saved snipe for this channel.' : 'There is no saved snipe to clear in this channel.', ephemeral: true });
  },
};
