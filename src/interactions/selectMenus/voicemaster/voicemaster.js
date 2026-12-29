import { handleVoiceSelect } from '../../../services/voiceMasterService.js';

export default ['kick', 'activity'].map((kind) => ({
    name: `vc_${kind}`,
    async execute(interaction, client, [channelId]) {
        await handleVoiceSelect(interaction, client, kind, channelId);
    },
}));
