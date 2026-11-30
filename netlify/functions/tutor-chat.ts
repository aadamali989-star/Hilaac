import { GoogleGenAI, ThinkingLevel } from '@google/genai';

function getSanitizedGeminiApiKey(): string {
  const raw = process.env.GEMINI_API_KEY || '';
  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

interface NetlifyEvent {
  httpMethod?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
}

type TutorMode = 'chat' | 'explain_simple' | 'summarize' | 'quiz';

function jsonResponse(statusCode: number, payload: unknown) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  };
}

function getModeInstructions(mode: TutorMode): string {
  switch (mode) {
    case 'explain_simple':
      return 'Explain difficult concepts in clear, everyday language and relatable analogies suitable for beginners, then add key clinical/scientific takeaways.';
    case 'summarize':
      return 'Produce a structured ### Executive Summary, ### Key Concepts & Mechanisms, and ### High-Yield Takeaways summarizing the provided lesson, textbook excerpt, or topic.';
    case 'quiz':
      return 'Generate 4 clear multiple-choice practice questions labeled 1–4 with options A–D, followed by a clearly separated ### Answers & Explanations section detailing why the correct option is right and distractors are wrong.';
    default:
      return 'Guide step-by-step reasoning across medical, scientific, or general educational topics and finish with a short ### Active Recall Check containing 1 practice question.';
  }
}

export async function handler(event: NetlifyEvent) {
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed.' });
  }

  const apiKey = getSanitizedGeminiApiKey();
  if (!apiKey) {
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

    let body: {
      message?: unknown;
      subject?: unknown;
      role?: unknown;
      language?: unknown;
      mode?: unknown;
      contextTitle?: unknown;
      contextBody?: unknown;
      history?: unknown;
    } = {};

    if (rawText) {
      try {
        body = JSON.parse(rawText) as typeof body;
      } catch {
        body = {};
      }
    }

    if (typeof body?.message !== 'string' || !body.message.trim()) {
      return jsonResponse(400, { error: 'Please enter a valid study question.' });
    }

    const message = body.message.trim().slice(0, 4000);
    const subject =
      typeof body.subject === 'string' && body.subject.trim()
        ? body.subject.trim().slice(0, 80)
        : 'General Sciences';
    const userRole =
      typeof body.role === 'string' && body.role.trim()
        ? body.role.trim().slice(0, 30)
        : 'student';
    const language = body.language === 'so' ? 'so' : body.language === 'en' ? 'en' : 'auto';
    const mode: TutorMode =
      body.mode === 'explain_simple' || body.mode === 'summarize' || body.mode === 'quiz'
        ? body.mode
        : 'chat';
    const contextTitle =
      typeof body.contextTitle === 'string' ? body.contextTitle.trim().slice(0, 180) : '';
    const contextBody =
      typeof body.contextBody === 'string' ? body.contextBody.trim().slice(0, 6000) : '';

    const historyList = Array.isArray(body.history)
      ? body.history
          .filter(
            (item): item is { sender: string; text: string } =>
              Boolean(item) &&
              typeof (item as { sender?: unknown }).sender === 'string' &&
              typeof (item as { text?: unknown }).text === 'string'
          )
          .slice(-10)
      : [];

    const conversationContext = historyList
      .map((h) => `${h.sender === 'user' ? 'Learner' : 'Tutor'}: ${h.text.slice(0, 1000)}`)
      .join('\n');

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    const languageCue =
      language === 'so'
        ? 'Respond primarily in natural, clear Somali (keeping essential Latin/medical scientific terms where helpful).'
        : language === 'en'
        ? 'Respond in clear English unless the learner specifically writes in Somali, in which case answer in Somali.'
        : 'Reply in the same language as the learner (English or Somali).';

    const systemInstruction = [
      'You are an expert medical, scientific, and general academic AI Teacher for Hilaac Health Center.',
      `Current focus subject: ${subject}. Learner role: ${userRole}. Study mode: ${mode}.`,
      languageCue,
      'Format responses cleanly using short ### section headings, concise bullet points, and **bold** for key concepts, drug names, receptors, pathways, or formulas.',
      getModeInstructions(mode),
      'Keep answers focused, accurate, and supportive. When discussing clinical medicine, briefly note that study guidance supports education and does not replace licensed clinical supervision.',
    ].join(' ');

    const promptSections: string[] = [];
    if (contextTitle || contextBody) {
      promptSections.push(
        `Lesson / Book Context${contextTitle ? ` (${contextTitle})` : ''}:\n${contextBody || '(Title provided above)'}`
      );
    }
    if (conversationContext) {
      promptSections.push(`Previous conversation:\n${conversationContext}`);
    }
    promptSections.push(`Learner request:\n${message}`);
    const fullPrompt = promptSections.join('\n\n');

    const modelsToTry = Array.from(
      new Set([process.env.GEMINI_MODEL || 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'])
    );
    let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
    let lastModelError: unknown = null;

    for (const model of modelsToTry) {
      try {
        response = await ai.models.generateContent({
          model,
          contents: fullPrompt,
          config: {
            systemInstruction,
            ...(model.startsWith('gemini-4')
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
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

    const reply = response.text?.trim();
    if (!reply) {
      return jsonResponse(502, {
        error: 'The AI tutor returned an empty response. Please try again.',
        code: 'AI_UPSTREAM_ERROR',
      });
    }

    return jsonResponse(200, { reply });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach AI tutor service.';
    const isInvalidKey =
      msg.includes('API_KEY_INVALID') ||
      msg.includes('API key not valid') ||
      msg.includes('PERMISSION_DENIED');
    return jsonResponse(isInvalidKey ? 401 : 502, {
      error: msg,
      code: isInvalidKey ? 'AI_KEY_INVALID' : 'AI_UPSTREAM_ERROR',
    });
  }
}
