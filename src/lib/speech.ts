import { AudioQuality, IOSOutputFormat } from 'expo-audio';
import type { RecordingOptions } from 'expo-audio';

import { callTool } from './api';
import type { Computer } from './api';

/**
 * What speech to text needs and no more: 16 kHz mono AAC. Every speech model
 * reads 16 kHz mono, so a take recorded that way is about a quarter of the
 * HIGH_QUALITY preset's bytes to send over the relay and decode, with nothing
 * left to downmix or resample on the computer.
 */
export const SPEECH_RECORDING: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 32_000,
  isMeteringEnabled: true,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM },
  web: { mimeType: 'audio/webm', bitsPerSecond: 32_000 },
};

/**
 * Asks the computer to load its speech model now, while you talk, so the words
 * come back as soon as you stop. Fire and forget: a computer too old to know
 * the call has nothing to warm, and the recording works the same without it.
 */
export function warmVoice(p: Computer, taskId?: string) {
  callTool(p, 'warm_voice', taskId ? { taskId } : {}).catch(() => {});
}
