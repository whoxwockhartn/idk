import { AttachmentBuilder, SlashCommandBuilder } from 'discord.js';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';

const run = promisify(execFile);
const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const MAX_SIDE = 4096;
const MAX_SECONDS = 8;
const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'video/mp4', 'video/quicktime', 'video/webm']);
// Tried in order until the GIF is small enough to upload.
const SIZES = [{ width: 480, fps: 15 }, { width: 320, fps: 10 }, { width: 240, fps: 8 }];

async function convert(input, output, { width, fps }) {
  const filter = `fps=${fps},scale='min(${width},iw)':-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse`;
  await run(
    'ffmpeg',
    ['-y', '-v', 'error', '-protocol_whitelist', 'file', '-t', String(MAX_SECONDS), '-i', input, '-vf', filter, '-loop', '0', output],
    { timeout: 60_000 },
  );
  return readFile(output);
}

export default {
  category: 'Tools',
  slashOnly: true,
  abuseProtection: { maxAttempts: 3, windowMs: 60_000 },
  data: new SlashCommandBuilder()
    .setName('gif')
    .setDescription('Turn an image or short video into a GIF')
    .addAttachmentOption((option) =>
      option.setName('file').setDescription('Image or video (max 25 MB, first 8 seconds of video)').setRequired(true),
    ),
  async execute(interaction) {
    const deferred = await InteractionHelper.safeDefer(interaction);
    if (!deferred) return;

    const reply = (content) => InteractionHelper.safeEditReply(interaction, { content });
    const file = interaction.options.getAttachment('file');
    const type = (file.contentType || '').split(';')[0].toLowerCase();
    if (!ALLOWED_TYPES.has(type)) return reply('Please upload a PNG, JPG, WEBP, BMP, MP4, MOV, or WEBM file.');
    if (file.size > MAX_INPUT_BYTES) return reply('That file is too large. The maximum size is 25 MB.');
    if (file.width > MAX_SIDE || file.height > MAX_SIDE) return reply(`That file is too big. Each side must be ${MAX_SIDE} pixels or less.`);

    let folder;
    try {
      const response = await fetch(file.url, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`Download failed (${response.status}).`);

      folder = await mkdtemp(join(tmpdir(), 'gif-'));
      const input = join(folder, 'input');
      await writeFile(input, Buffer.from(await response.arrayBuffer()));

      for (const size of SIZES) {
        const gif = await convert(input, join(folder, 'output.gif'), size);
        if (gif.length <= MAX_OUTPUT_BYTES) {
          return await InteractionHelper.safeEditReply(interaction, {
            files: [new AttachmentBuilder(gif, { name: 'converted.gif' })],
          });
        }
      }
      return await reply('The GIF came out too large. Try a shorter or smaller clip.');
    } catch (error) {
      logger.error('GIF command error:', error);
      return await reply("I couldn't turn that into a GIF. Try a different file.");
    } finally {
      if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
  },
};
