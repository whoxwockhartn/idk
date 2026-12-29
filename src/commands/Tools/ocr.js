import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { createWorker } from 'tesseract.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'image/bmp',
    'image/tiff',
]);

export default {
    category: 'Tools',
    slashOnly: true,
    data: new SlashCommandBuilder()
        .setName('ocr')
        .setDescription('Extract text from an image')
        .addAttachmentOption((option) =>
            option
                .setName('image')
                .setDescription('Image to read (PNG, JPG, WEBP, BMP, or TIFF; max 8 MB)')
                .setRequired(true),
        ),

    async execute(interaction) {
        const deferred = await InteractionHelper.safeDefer(interaction, {
            flags: MessageFlags.Ephemeral,
        });
        if (!deferred) return;

        const attachment = interaction.options.getAttachment('image');
        const contentType = (attachment.contentType || '').split(';')[0].toLowerCase();
        if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
            await InteractionHelper.safeEditReply(interaction, {
                content: 'Please upload a PNG, JPG, WEBP, BMP, or TIFF image.',
            });
            return;
        }
        if (attachment.size > MAX_IMAGE_BYTES) {
            await InteractionHelper.safeEditReply(interaction, {
                content: 'That image is too large. The maximum size is 8 MB.',
            });
            return;
        }

        let worker;
        try {
            const response = await fetch(attachment.url, {
                signal: AbortSignal.timeout(20_000),
            });
            if (!response.ok) throw new Error(`Image download failed (${response.status}).`);
            const imageBuffer = Buffer.from(await response.arrayBuffer());
            if (imageBuffer.length > MAX_IMAGE_BYTES) {
                throw new Error('The downloaded image is larger than 8 MB.');
            }

            worker = await createWorker('eng');
            const { data } = await worker.recognize(imageBuffer);
            const recognizedText = (data.text || '').trim();
            if (!recognizedText) {
                await InteractionHelper.safeEditReply(interaction, {
                    content: 'I could not find readable text in that image. Try a clearer image.',
                });
                return;
            }

            const output = recognizedText.length > 1800
                ? `${recognizedText.slice(0, 1800)}\n\n… Text shortened to fit Discord's message limit.`
                : recognizedText;
            await InteractionHelper.safeEditReply(interaction, {
                content: `**Extracted text:**\n\`\`\`\n${output}\n\`\`\``,
            });
        } catch (error) {
            await InteractionHelper.safeEditReply(interaction, {
                content: 'OCR could not read that image. Please try again with a clear image. If this keeps happening, check the bot logs.',
            });
            throw error;
        } finally {
            if (worker) await worker.terminate().catch(() => {});
        }
    },
};