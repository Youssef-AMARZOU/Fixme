import { env } from '../config/env';

export interface AiAssistResult {
  /** False until the external RAG API is configured. */
  available: boolean;
  /** Human-readable explanation when unavailable. */
  reason?: string;
  /** Answer text, once the RAG API is integrated. */
  answer?: string;
  /** Estimated price range, once the RAG API returns one. */
  estimatedPriceRangeDh?: { min: number; max: number } | null;
}

/**
 * AI / RAG integration — SKELETON ONLY.
 *
 * The external RAG API is being developed separately. Its
 * endpoints, request format and response format are UNKNOWN,
 * so this module deliberately does NOT call anything yet.
 * Inventing an endpoint here would ship a broken integration.
 *
 * When the RAG API documentation arrives:
 *   1. Fill RAG_API_URL / RAG_API_KEY in backend/.env.
 *   2. Implement the call in assist() exactly as documented.
 *   3. Keep the fallback below for when the API is down.
 *
 * The rest of the application works fully without the RAG API.
 */
export async function assist(_query: string, _context?: Record<string, unknown>): Promise<AiAssistResult> {
  if (!env.RAG_API_URL || !env.RAG_API_KEY) {
    return {
      available: false,
      reason:
        'The external RAG API is not configured yet (RAG_API_URL / RAG_API_KEY). ' +
        'Fixpert falls back to the built-in assistant behaviour. ' +
        'Provide the RAG API documentation to enable it.',
    };
  }

  // RAG_API_URL is set, but no endpoint contract exists yet.
  // Do not guess one — fail loudly instead of silently wrong.
  return {
    available: false,
    reason:
      'RAG_API_URL is set, but the RAG API request/response contract ' +
      'has not been provided yet. No request was sent.',
  };
}
