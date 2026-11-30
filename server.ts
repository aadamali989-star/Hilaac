import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getSanitizedGeminiApiKey(): string {
  const raw = process.env.GEMINI_API_KEY || '';
  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getSanitizedGeminiApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'hilaac-health-study-suite',
      aiConfigured: Boolean(getSanitizedGeminiApiKey()),
    });
  });

  app.post('/api/tutor/chat', async (req, res) => {
    const apiKey = getSanitizedGeminiApiKey();
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in the server environment.',
        code: 'AI_NOT_CONFIGURED',
      });
      return;
    }

    try {
      const body = req.body as {
        message?: unknown;
        subject?: unknown;
        role?: unknown;
        language?: unknown;
        mode?: unknown;
        contextTitle?: unknown;
        contextBody?: unknown;
        history?: unknown;
      };

      if (typeof body?.message !== 'string' || !body.message.trim()) {
        res.status(400).json({ error: 'Please enter a valid study question.' });
        return;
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
      const mode =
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

      const ai = getGeminiClient();
      const languageCue =
        language === 'so'
          ? 'Respond primarily in natural, clear Somali (keeping essential Latin/medical scientific terms where helpful).'
          : language === 'en'
          ? 'Respond in clear English unless the learner specifically writes in Somali, in which case answer in Somali.'
          : 'Reply in the same language as the learner (English or Somali).';

      const modeInstruction =
        mode === 'explain_simple'
          ? 'Explain difficult concepts in clear, everyday language and relatable analogies suitable for beginners, then add key clinical/scientific takeaways.'
          : mode === 'summarize'
          ? 'Produce a structured ### Executive Summary, ### Key Concepts & Mechanisms, and ### High-Yield Takeaways summarizing the provided lesson, textbook excerpt, or topic.'
          : mode === 'quiz'
          ? 'Generate 4 clear multiple-choice practice questions labeled 1–4 with options A–D, followed by a clearly separated ### Answers & Explanations section detailing why the correct option is right and distractors are wrong.'
          : 'Guide step-by-step reasoning across medical, scientific, or general educational topics and finish with a short ### Active Recall Check containing 1 practice question.';

      const systemInstruction = [
        'You are an expert medical, scientific, and general academic AI Teacher for Hilaac Health Center.',
        `Current focus subject: ${subject}. Learner role: ${userRole}. Study mode: ${mode}.`,
        languageCue,
        'Format responses cleanly using short ### section headings, concise bullet points, and **bold** for key concepts, drug names, receptors, pathways, or formulas.',
        modeInstruction,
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
        res.status(502).json({
          error: 'The AI tutor returned an empty response. Please try again.',
          code: 'AI_UPSTREAM_ERROR',
        });
        return;
      }

      res.json({ reply });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI tutor service.';
      console.error('AI Tutor error:', msg);
      const isInvalidKey =
        msg.includes('API_KEY_INVALID') ||
        msg.includes('API key not valid') ||
        msg.includes('PERMISSION_DENIED');
      res.status(isInvalidKey ? 401 : 502).json({
        error: msg,
        code: isInvalidKey ? 'AI_KEY_INVALID' : 'AI_UPSTREAM_ERROR',
      });
    }
  });

  app.post('/api/tutor/flashcard-hint', async (req, res) => {
    if (!getSanitizedGeminiApiKey()) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in the server environment.',
        code: 'AI_NOT_CONFIGURED',
      });
      return;
    }

    try {
      const body = req.body as { front?: unknown; back?: unknown; subject?: unknown };
      if (typeof body?.front !== 'string' || !body.front.trim()) {
        res.status(400).json({ error: 'Flashcard prompt is required.' });
        return;
      }
      const front = body.front.trim().slice(0, 300);
      const back = typeof body.back === 'string' ? body.back.trim().slice(0, 500) : '';
      const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 80) : 'Medical Sciences';

      const ai = getGeminiClient();
      const modelsToTry = Array.from(
        new Set([process.env.GEMINI_MODEL || 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'])
      );
      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let lastModelError: unknown = null;

      for (const model of modelsToTry) {
        try {
          response = await ai.models.generateContent({
            model,
            contents: `Subject: ${subject}\nCard front: ${front}\nCard answer: ${back}\nProvide a short 1-2 sentence memorable clinical mnemonic or memory hook without repeating the full answer verbatim.`,
            config: {
              systemInstruction: 'You provide concise medical memory hooks and active recall hints under 60 words.',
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

      res.json({ hint: response.text?.trim() || 'Focus on the primary receptor or pathway involved.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate flashcard hint.';
      res.status(502).json({ error: msg, code: 'AI_UPSTREAM_ERROR' });
    }
  });

  if (!isProduction) {
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
const BaseHTMLElement = typeof HTMLElement !== "undefined" ? HTMLElement : class {};
class ErrorOverlay extends BaseHTMLElement {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.get('/manifest.json', (_req, res) => {
      const manifestFile = path.join(distPath, 'manifest.webmanifest');
      if (fs.existsSync(manifestFile)) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(manifestFile);
        return;
      }
      res.status(404).json({ error: 'Manifest not found' });
    });
    app.use(
      express.static(distPath, {
        dotfiles: 'allow',
        setHeaders(res, filePath) {
          if (filePath.endsWith('manifest.webmanifest') || filePath.endsWith('manifest.json')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.endsWith('sw.js')) {
            res.setHeader('Service-Worker-Allowed', '/');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.endsWith('assetlinks.json')) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
