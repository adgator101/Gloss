import * as z from 'zod/mini';
import type { ApiConfig } from '../config.ts';

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MiB (~30s compressed speech)
const ALLOWED_LOCALES = new Set(['en-US', 'en-GB', 'en-AU']);
const ALLOWED_MIME_TYPES = new Set([
  'audio/wav',
  'audio/wave',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
]);

export const speechAssessRequestSchema = z.strictObject({
  referenceText: z.string().check(z.minLength(1), z.maxLength(300)),
  locale: z.optional(z.enum(['en-US', 'en-GB', 'en-AU'])),
  mimeType: z.enum(['audio/wav', 'audio/wave', 'audio/webm', 'audio/ogg', 'audio/mpeg']),
  durationSeconds: z.int().check(z.minimum(1), z.maximum(30)),
  audioBase64: z.string().check(z.minLength(16), z.maxLength(Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 8)),
});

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

/**
 * Ephemeral pronunciation assessment via Azure AI Speech REST API.
 * Audio bytes live strictly in memory for this single request and are NEVER persisted.
 */
export async function assessPronunciationEphemeral(
  input: z.infer<typeof speechAssessRequestSchema>,
  speech: NonNullable<ApiConfig['speech']>,
  fetchFn: typeof fetch = fetch,
): Promise<SpeechAssessmentResult> {
  const locale = input.locale ?? 'en-US';
  if (!ALLOWED_LOCALES.has(locale) || !ALLOWED_MIME_TYPES.has(input.mimeType)) {
    throw new Error('Unsupported locale or audio format.');
  }
  const audioBuffer = Buffer.from(input.audioBase64, 'base64');
  if (audioBuffer.length === 0 || audioBuffer.length > MAX_AUDIO_BYTES) {
    throw new Error('Audio payload exceeds the 2 MiB limit.');
  }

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
      'Content-Type': input.mimeType,
      Accept: 'application/json',
    },
    body: new Uint8Array(audioBuffer),
  });

  // Zero out audio buffer promptly after sending.
  audioBuffer.fill(0);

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
