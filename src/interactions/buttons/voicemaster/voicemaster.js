import { handleVoiceButton } from '../../../services/voiceMasterService.js';

export default {
    name: 'vc',
    async execute(interaction, client, [action]) {
        await handleVoiceButton(interaction, client, action);
    },
};
