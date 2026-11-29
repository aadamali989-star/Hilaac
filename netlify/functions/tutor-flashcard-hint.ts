import { GoogleGenAI } from '@google/genai';

interface NetlifyEvent {
  httpMethod?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
}

function jsonResponse(statusCode: number, payload: unknown) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in Netlify Environment Variables.');
  }
  return new GoogleGenAI({ apiKey });
}

export async function handler(event: NetlifyEvent) {
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed.' });
  }

  if (!process.env.GEMINI_API_KEY) {
    return jsonResponse(503, {
      error: 'GEMINI_API_KEY is not configured in Netlify Environment Variables.',
      code: 'AI_NOT_CONFIGURED',
    });
  }

  try {
    let rawText = event.body || '';
    if (event.isBase64Encoded && rawText) {
      rawText = Buffer.from(rawText, 'base64').toString('utf8');
    }

    let body: { front?: unknown; back?: unknown; subject?: unknown } = {};
    if (rawText) {
      try {
        body = JSON.parse(rawText) as typeof body;
      } catch {
        body = {};
      }
    }

    if (typeof body?.front !== 'string' || !body.front.trim()) {
      return jsonResponse(400, { error: 'Flashcard prompt is required.' });
    }

    const front = body.front.trim().slice(0, 300);
    const back = typeof body.back === 'string' ? body.back.trim().slice(0, 500) : '';
    const subject =
      typeof body.subject === 'string' ? body.subject.trim().slice(0, 80) : 'Medical Sciences';

    const ai = getGeminiClient();
    const modelsToTry = [process.env.GEMINI_MODEL || 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
    let lastModelError: unknown = null;

    for (const model of modelsToTry) {
      try {
        response = await ai.models.generateContent({
          model,
          contents: `Subject: ${subject}\nCard front: ${front}\nCard answer: ${back}\nProvide a short 1-2 sentence memorable clinical mnemonic or memory hook without repeating the full answer verbatim.`,
          config: {
            systemInstruction:
              'You provide concise medical memory hooks and active recall hints under 60 words.',
          },
        });
        break;
      } catch (err) {
        lastModelError = err;
      }
    }

    if (!response) {
      throw lastModelError instanceof Error
        ? lastModelError
        : new Error('Unable to reach Gemini model.');
    }

    return jsonResponse(200, {
      hint: response.text?.trim() || 'Focus on the primary receptor or pathway involved.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to generate flashcard hint.';
    return jsonResponse(500, { error: msg });
  }
}
