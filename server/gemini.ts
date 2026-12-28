import { GoogleGenAI } from '@google/genai';
import { geminiApiBreaker } from './resilience.ts';

const PRIMARY_TEXT_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_TEXT_MODEL = 'gemini-helium';

const clientCache = new Map<string, GoogleGenAI>();

export function getGeminiApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim() || '';
  if (!key || key === 'MY_GEMINI_API_KEY') return '';
  return key;
}

export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

export function createGeminiClient(timeoutMs = 15_000): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  const cacheKey = `${apiKey}:${timeoutMs}`;
  const cached = clientCache.get(cacheKey);
  if (cached) return cached;

  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: timeoutMs,
    },
  });
  clientCache.set(cacheKey, client);
  return client;
}

function isRetryableUpstreamError(err: unknown): boolean {
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const status = (err as { status?: number } | null)?.status;
  return (
    status === 503 ||
    status === 429 ||
    status === 504 ||
    rawMsg.includes('503') ||
    rawMsg.includes('UNAVAILABLE') ||
    rawMsg.toLowerCase().includes('high demand') ||
    rawMsg.toLowerCase().includes('timed out') ||
    rawMsg.includes('DEADLINE_EXCEEDED')
  );
}

export interface GeminiInteractionOptions {
  systemInstruction: string;
  input: string | Array<Record<string, unknown>>;
  jsonSchema?: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
  timeoutMs?: number;
  models?: string[];
}

export interface GeminiInteractionResult {
  text: string;
  model: string;
}

export async function runGeminiInteraction(
  options: GeminiInteractionOptions
): Promise<GeminiInteractionResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const candidateModels = options.models?.length
    ? options.models
    : [PRIMARY_TEXT_MODEL, FALLBACK_TEXT_MODEL];

  const ai = createGeminiClient(timeoutMs);

  return geminiApiBreaker.execute(async () => {
    let lastError: unknown = new Error('Gemini request failed.');

    for (let i = 0; i < candidateModels.length; i += 1) {
      const model = candidateModels[i];
      const isLast = i === candidateModels.length - 1;
      let timer: ReturnType<typeof setTimeout> | undefined;

      try {
        const requestPromise = ai.interactions.create({
          model,
          system_instruction: options.systemInstruction,
          input: options.input as Parameters<typeof ai.interactions.create>[0]['input'],
          store: false,
          generation_config: {
            thinking_level: options.thinkingLevel ?? 'minimal',
          },
          ...(options.jsonSchema
            ? {
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: options.jsonSchema,
                },
              }
            : {}),
        });

        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Gemini request timed out on ${model}.`)),
            timeoutMs + 1000
          );
        });

        const interaction = await Promise.race([requestPromise, timeoutPromise]);
        const text = interaction.output_text?.trim() || '';
        if (!text) {
          throw new Error(`Gemini returned an empty response on ${model}.`);
        }
        return { text, model };
      } catch (err) {
        lastError = err;
        if (!isLast && isRetryableUpstreamError(err)) {
          await new Promise((resolve) => setTimeout(resolve, 150));
          continue;
        }
        if (!isLast && err instanceof Error && err.message.includes('empty response')) {
          continue;
        }
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    throw lastError;
  });
}
