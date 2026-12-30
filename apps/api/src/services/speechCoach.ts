import * as z from 'zod/mini';
import type { ApiConfig } from '../config.ts';

const BYTES_PER_SECOND = 16_000 * 2;
const HEADER_BYTES = 44;
export const MAX_AUDIO_BYTES = HEADER_BYTES + 30 * BYTES_PER_SECOND;

export const speechAssessRequestSchema = z.strictObject({
  referenceText: z.string().check(z.minLength(1), z.maxLength(300)),
  locale: z.optional(z.enum(['en-US', 'en-GB', 'en-AU'])),
  mimeType: z.enum(['audio/wav', 'audio/wave']),
  durationSeconds: z.optional(z.int().check(z.minimum(1), z.maximum(30))),
  audioBase64: z.string().check(z.minLength(60), z.maxLength(4 * Math.ceil(MAX_AUDIO_BYTES / 3))),
});

// Accept a single canonical PCM stream. Reject metadata and extra chunks so the
// bytes we bill and those the provider decodes describe the same duration.
function measuredSeconds(audio: Buffer): number | null {
  const size = audio.length - HEADER_BYTES;
  if (
    size <= 0 ||
    size % 2 !== 0 ||
    audio.length > MAX_AUDIO_BYTES ||
    audio.toString('latin1', 0, 4) !== 'RIFF' ||
    audio.readUInt32LE(4) !== audio.length - 8 ||
    audio.toString('latin1', 8, 16) !== 'WAVEfmt ' ||
    audio.readUInt32LE(16) !== 16 ||
    audio.readUInt16LE(20) !== 1 ||
    audio.readUInt16LE(22) !== 1 ||
    audio.readUInt32LE(24) !== 16_000 ||
    audio.readUInt32LE(28) !== BYTES_PER_SECOND ||
    audio.readUInt16LE(32) !== 2 ||
    audio.readUInt16LE(34) !== 16 ||
    audio.toString('latin1', 36, 40) !== 'data' ||
    audio.readUInt32LE(40) !== size
  )
    return null;
  return Math.ceil(size / BYTES_PER_SECOND);
}

const azureResponseSchema = z.object({
  RecognitionStatus: z.string(),
  DisplayText: z.optional(z.string()),
  NBest: z.optional(
    z.array(
      z.object({
        Confidence: z.optional(z.number()),
        PronunciationAssessment: z.optional(
          z.object({
            AccuracyScore: z.optional(z.number()),
            FluencyScore: z.optional(z.number()),
            CompletenessScore: z.optional(z.number()),
            PronScore: z.optional(z.number()),
            ProsodyScore: z.optional(z.number()),
          }),
        ),
        Words: z.optional(
          z.array(
            z.object({
              Word: z.string(),
              PronunciationAssessment: z.optional(
                z.object({
                  AccuracyScore: z.optional(z.number()),
                  ErrorType: z.optional(z.string()),
                }),
              ),
              Phonemes: z.optional(
                z.array(
                  z.object({
                    Phoneme: z.string(),
                    PronunciationAssessment: z.optional(
                      z.object({ AccuracyScore: z.optional(z.number()) }),
                    ),
                  }),
                ),
              ),
            }),
          ),
        ),
      }),
    ),
  ),
});

export interface SpeechAssessmentResult {
  status: string;
  transcript: string;
  overallScore: number | null;
  accuracyScore: number | null;
  fluencyScore: number | null;
  completenessScore: number | null;
  prosodyScore: number | null;
  words: Array<{
    word: string;
    accuracyScore: number | null;
    errorType: string | null;
    phonemes: Array<{ phoneme: string; accuracyScore: number | null }>;
  }>;
}

type SpeechInput = z.infer<typeof speechAssessRequestSchema>;
type SpeechConfig = NonNullable<ApiConfig['speech']>;

export async function assessPronunciationEphemeral(
  input: SpeechInput,
  speech: SpeechConfig,
  reserveSeconds: (seconds: number) => Promise<{ allowed: boolean; used: number }>,
  fetchFn: typeof fetch = fetch,
) {
  const audio = Buffer.from(input.audioBase64, 'base64');
  try {
    const seconds = measuredSeconds(audio);
    if (
      !seconds ||
      !input.referenceText.trim() ||
      audio.toString('base64') !== input.audioBase64 ||
      (input.durationSeconds !== undefined && input.durationSeconds !== seconds)
    )
      return { status: 'invalid' } as const;
    const quota = await reserveSeconds(seconds);
    if (!quota.allowed) return { status: 'quota' } as const;
    const assessment = await sendAudio(input, audio, speech, fetchFn);
    return {
      status: 'ok',
      assessment,
      remainingSecondsToday: speech.dailySecondsQuota - quota.used,
    } as const;
  } finally {
    // Wipe our decoded request buffer on every exit, including transport errors.
    audio.fill(0);
  }
}

async function sendAudio(
  input: SpeechInput,
  audio: Buffer<ArrayBuffer>,
  speech: SpeechConfig,
  fetchFn: typeof fetch,
): Promise<SpeechAssessmentResult> {
  const locale = input.locale ?? 'en-US';
  const assessmentHeader = Buffer.from(
    JSON.stringify({
      ReferenceText: input.referenceText.trim(),
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      EnableMiscue: true,
      EnableProsodyAssessment: true,
    }),
  ).toString('base64');

  const url = `https://${encodeURIComponent(speech.region)}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${encodeURIComponent(locale)}&format=detailed`;
  const response = await fetchFn(url, {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
    headers: {
      'Ocp-Apim-Subscription-Key': speech.key,
      'Pronunciation-Assessment': assessmentHeader,
      'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
      Accept: 'application/json',
    },
    body: audio,
  });

  if (!response.ok) {
    throw new Error(`Speech assessment provider error (${response.status}).`);
  }

  const data = azureResponseSchema.parse(await response.json());
  const best = data.NBest?.[0];
  const score = best?.PronunciationAssessment;
  return {
    status: data.RecognitionStatus,
    transcript: data.DisplayText ?? '',
    overallScore: score?.PronScore ?? null,
    accuracyScore: score?.AccuracyScore ?? null,
    fluencyScore: score?.FluencyScore ?? null,
    completenessScore: score?.CompletenessScore ?? null,
    prosodyScore: score?.ProsodyScore ?? null,
    words: (best?.Words ?? []).map((w) => ({
      word: w.Word,
      accuracyScore: w.PronunciationAssessment?.AccuracyScore ?? null,
      errorType: w.PronunciationAssessment?.ErrorType ?? null,
      phonemes: (w.Phonemes ?? []).map((p) => ({
        phoneme: p.Phoneme,
        accuracyScore: p.PronunciationAssessment?.AccuracyScore ?? null,
      })),
    })),
  };
}
