import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState, useAudioStream } from 'expo-audio';
import type { AudioStreamBuffer } from 'expo-audio';
import { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { callTool, capabilitiesOf } from './api';
import type { Computer } from './api';
import { newId } from './crypto';
import { SPEECH_RECORDING } from './speech';

/**
 * A finished take, as the computer gets it: a recording to send (`base64`), or
 * the id of a live stream it has already heard while you talked. `sent`
 * settles once every piece of the stream has reached the computer.
 */
export type Take = { base64: string } | { stream: string; sent: Promise<void> };

/** Half a second of 16 kHz 16-bit mono per piece: small enough that the computer hears the take as it happens. */
const PIECE_BYTES = 16_000;
const RATE = 16_000;
/** How often the fallback recorder reports its level. */
const METER_MS = 100;

/**
 * The microphone for speech to text. Talking to a computer that listens live
 * (NovaDesk), the speech streams to it while you talk, and it turns each
 * phrase into words as you pause: when you stop, only the last phrase is left.
 * Anything else gets a recording to send when you stop, as before.
 *
 * `metering` (dB, 0 is loudest) and `durationMillis` follow the take either way,
 * for a waveform and for telling when someone has stopped talking.
 */
export function useVoice(computer: Computer | undefined) {
  // Whether this computer listens live, once it has said (a change of computer starts over).
  const [listens, setListens] = useState<{ id: string; live: boolean } | null>(null);
  useEffect(() => {
    let current = true;
    if (computer && Platform.OS !== 'web')
      capabilitiesOf(computer)
        .then((caps) => current && setListens({ id: computer.id, live: caps.voiceStream }))
        .catch(() => {});
    return () => {
      current = false;
    };
  }, [computer]);
  const live = !!computer && listens?.id === computer.id && listens.live;

  const recorder = useAudioRecorder(SPEECH_RECORDING);
  const recorded = useAudioRecorderState(recorder, METER_MS);

  // The live take: its id, the next piece's number, the bytes not yet sent and the pieces in flight.
  const take = useRef<{ id: string; seq: number; held: Uint8Array[]; heldBytes: number; rate: number; sending: Promise<unknown>[] } | null>(null);
  const [heard, setHeard] = useState({ streaming: false, metering: -160, durationMillis: 0 });
  const sendPiece = (end: boolean) => {
    const current = take.current;
    if (!current || !computer) return;
    const data = toBase64(current.held, current.heldBytes);
    current.held = [];
    current.heldBytes = 0;
    current.sending.push(callTool(computer, 'voice_stream', { id: current.id, seq: current.seq++, data, rate: current.rate, end }));
  };
  const { stream } = useAudioStream({
    sampleRate: RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer: (buffer: AudioStreamBuffer) => {
      const current = take.current;
      if (!current) return;
      const bytes = new Uint8Array(buffer.data);
      current.held.push(bytes);
      current.heldBytes += bytes.length;
      current.rate = buffer.sampleRate;
      if (current.heldBytes >= PIECE_BYTES) sendPiece(false);
      setHeard({ streaming: true, metering: loudness(bytes), durationMillis: buffer.timestamp * 1000 });
    },
  });

  /** Opens the microphone; false when the person has not allowed it. */
  const start = async () => {
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) return false;
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
    if (live) {
      take.current = { id: newId(), seq: 0, held: [], heldBytes: 0, rate: RATE, sending: [] };
      setHeard({ streaming: true, metering: -160, durationMillis: 0 });
      try {
        await stream.start();
      } catch (error) {
        take.current = null;
        setHeard({ streaming: false, metering: -160, durationMillis: 0 });
        throw error;
      }
    } else {
      await recorder.prepareToRecordAsync();
      recorder.record();
    }
    return true;
  };

  /** Closes the microphone: the take, or null when there is nothing to send. */
  const stop = async (): Promise<Take | null> => {
    const current = take.current;
    if (current) {
      stream.stop();
      sendPiece(true);
      take.current = null;
      setHeard({ streaming: false, metering: -160, durationMillis: 0 });
      return { stream: current.id, sent: Promise.all(current.sending).then(() => undefined) };
    }
    await recorder.stop();
    const uri = recorder.uri;
    return uri ? { base64: await readRecording(uri) } : null;
  };

  /** Throws the take away. */
  const cancel = async () => {
    const current = take.current;
    if (current) {
      stream.stop();
      take.current = null;
      setHeard({ streaming: false, metering: -160, durationMillis: 0 });
      if (computer) callTool(computer, 'voice_stream', { id: current.id, cancel: true }).catch(() => {});
      return;
    }
    await recorder.stop();
  };

  const streaming = heard.streaming;
  return {
    start,
    stop,
    cancel,
    recording: streaming || recorded.isRecording,
    metering: streaming ? heard.metering : recorded.metering,
    durationMillis: streaming ? heard.durationMillis : (recorded.durationMillis ?? 0),
  };
}

/** A recording as base64: expo-file-system reads it on a phone; the web has only a blob URL. */
async function readRecording(uri: string): Promise<string> {
  if (Platform.OS !== 'web') return new File(uri).base64();
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** 16-bit little-endian PCM's loudness in dB (0 is the loudest; silence -160), like a recorder's metering. */
export function loudness(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = Math.floor(bytes.byteLength / 2);
  if (!count) return -160;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const sample = view.getInt16(i * 2, true) / 32_768;
    sum += sample * sample;
  }
  const rms = Math.sqrt(sum / count);
  return rms > 0 ? Math.max(-160, 20 * Math.log10(rms)) : -160;
}

function toBase64(pieces: Uint8Array[], total: number): string {
  const joined = new Uint8Array(total);
  let at = 0;
  for (const piece of pieces) {
    joined.set(piece, at);
    at += piece.length;
  }
  let binary = '';
  for (let i = 0; i < joined.length; i += 0x8000) binary += String.fromCharCode(...joined.subarray(i, i + 0x8000));
  return btoa(binary);
}
