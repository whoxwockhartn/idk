import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';

export default {
  category: 'Tools',
  slashOnly: true,
  data: new SlashCommandBuilder().setName('s').setDescription('Show the most recently deleted message in this channel'),
  async execute(interaction, config, client) {
    const sniped = client.snipes?.get(interaction.channelId);
    if (!sniped) return interaction.reply({ content: 'There is no recently deleted message in this channel.', ephemeral: true });
    const embed = new EmbedBuilder().setColor(0x5865f2)
      .setAuthor({ name: sniped.authorTag || 'Unknown user', ...(sniped.authorAvatar ? { iconURL: sniped.authorAvatar } : {}) })
      .setDescription(sniped.content?.trim() || '*No text content.*')
      .addFields(
        { name: 'Deleted', value: '<t:' + Math.floor(sniped.deletedTimestamp / 1000) + ':R>', inline: true },
        { name: 'Sent', value: '<t:' + Math.floor(sniped.createdTimestamp / 1000) + ':R>', inline: true },
      ).setFooter({ text: 'Latest deleted message in this channel' });
    const image = sniped.attachments?.find((file) => file.contentType?.startsWith('image/'));
    if (image?.url) embed.setImage(image.url);
    if (sniped.attachments?.length) {
      const links = sniped.attachments.map((file) => '[' + file.name + '](' + file.url + ')').join('\n');
      embed.addFields({ name: 'Attachments', value: links.slice(0, 1024) });
    }
    await interaction.reply({ embeds: [embed] });
  },
};
