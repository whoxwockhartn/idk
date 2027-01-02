import { AttachmentBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';

const run = promisify(execFile);
const MAX_INPUT_BYTES = 25 * 1024 * 1024;
// Discord's sticker limits: 320x320, 512 KB, animations up to 5 seconds.
const MAX_STICKER_BYTES = 512 * 1024;
const MAX_SECONDS = 5;
const MAX_SIDE = 4096;
const STILL_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/bmp']);
const MOVING_TYPES = new Set(['image/gif', 'video/mp4', 'video/quicktime', 'video/webm']);

const fit = (side) =>
  `scale=${side}:${side}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=320:320:(ow-iw)/2:(oh-ih)/2:color=black@0`;
const withPalette = (filter, colors) =>
  `${filter},split[a][b];[a]palettegen=max_colors=${colors}[p];[b][p]paletteuse`;

// Tried in order until the sticker is small enough.
const STILL_STEPS = [fit(320), withPalette(fit(320), 128), withPalette(fit(240), 64)];
const MOVING_STEPS = [
  withPalette(`fps=15,${fit(320)}`, 128),
  withPalette(`fps=10,${fit(240)}`, 64),
  withPalette(`fps=8,${fit(160)}`, 32),
];

async function makeSticker(input, folder, moving) {
  const output = join(folder, moving ? 'sticker.gif' : 'sticker.png');
  const outputOptions = moving ? ['-loop', '0'] : ['-frames:v', '1'];

  for (const filter of moving ? MOVING_STEPS : STILL_STEPS) {
    await run(
      'ffmpeg',
      ['-y', '-v', 'error', '-protocol_whitelist', 'file', '-t', String(MAX_SECONDS), '-i', input, '-vf', filter, ...outputOptions, output],
      { timeout: 60_000 },
    );
    const data = await readFile(output);
    if (data.length <= MAX_STICKER_BYTES) return data;
  }
  return null;
}

export default {
  category: 'Tools',
  slashOnly: true,
  abuseProtection: { maxAttempts: 3, windowMs: 60_000 },
  data: new SlashCommandBuilder()
    .setName('sticker')
    .setDescription('Add a sticker to this server from an image, GIF, or short video')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuildExpressions)
    .addAttachmentOption((option) =>
      option.setName('file').setDescription('Image, GIF, or video (first 5 seconds)').setRequired(true),
    )
    .addStringOption((option) =>
      option.setName('name').setDescription('Sticker name').setMinLength(2).setMaxLength(30).setRequired(true),
    )
    .addStringOption((option) =>
      option.setName('emoji').setDescription('Related emoji word, such as smile').setMaxLength(100),
    ),
  async execute(interaction) {
    const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    if (!deferred) return;

    const reply = (content) => InteractionHelper.safeEditReply(interaction, { content });
    const file = interaction.options.getAttachment('file');
    const name = interaction.options.getString('name').trim();
    const tags = interaction.options.getString('emoji')?.trim() || 'smile';
    const type = (file.contentType || '').split(';')[0].toLowerCase();
    const moving = MOVING_TYPES.has(type);

    if (!moving && !STILL_TYPES.has(type)) return reply('Please upload a PNG, JPG, WEBP, BMP, GIF, MP4, MOV, or WEBM file.');
    if (file.size > MAX_INPUT_BYTES) return reply('That file is too large. The maximum size is 25 MB.');
    if (file.width > MAX_SIDE || file.height > MAX_SIDE) return reply(`Each side must be ${MAX_SIDE} pixels or less.`);
    if (name.length < 2) return reply('The name needs at least 2 characters.');

    let folder;
    try {
      const response = await fetch(file.url, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`Download failed (${response.status}).`);

      folder = await mkdtemp(join(tmpdir(), 'sticker-'));
      const input = join(folder, 'input');
      await writeFile(input, Buffer.from(await response.arrayBuffer()));

      const data = await makeSticker(input, folder, moving);
      if (!data) return await reply('I could not get that under the 512 KB sticker limit. Try a shorter or simpler file.');

      const sticker = await interaction.guild.stickers.create({
        file: new AttachmentBuilder(data, { name: moving ? 'sticker.gif' : 'sticker.png' }),
        name,
        tags,
        reason: `Added by ${interaction.user.tag}`,
      });
      return await reply(`Added the sticker **${sticker.name}**. Find it in the sticker picker.`);
    } catch (error) {
      logger.error('Sticker command error:', error);
      if (error.code === 30039) return await reply('This server has no free sticker slots. Delete one or boost the server.');
      if (error.code === 50013) return await reply('I need the **Create Expressions** and **Manage Expressions** permissions.');
      return await reply("I couldn't make that sticker. Try a different file or name.");
    } finally {
      if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
  },
};
