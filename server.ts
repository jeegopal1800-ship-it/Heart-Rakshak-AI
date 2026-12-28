import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from both cwd and server directory so standalone runs outside AI Studio always find GEMINI_API_KEY.
// Existing host environment variables are never overwritten (override: false).
dotenv.config({ path: path.resolve(process.cwd(), '.env'), override: false });
const serverEnvPath = path.resolve(__dirname, '.env');
if (serverEnvPath !== path.resolve(process.cwd(), '.env') && fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath, override: false });
}

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const PLACEHOLDER_KEY_PATTERNS = [
  /^MY_GEMINI_API_KEY$/i,
  /^YOUR_GEMINI_API_KEY$/i,
  /^YOUR_API_KEY$/i,
  /^REPLACE_ME$/i,
  /^INSERT_.*$/i,
  /^<.*>$/,
];

function isUsableApiKey(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (trimmed.length < 8) return false;
  return !PLACEHOLDER_KEY_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function resolveGeminiApiKey(): string | undefined {
  const priorityKeys = [
    'GEMINI_API_KEY',
    'gemini_api_key',
    'GEMINI_API',
    'GEMINI_KEY',
    'GOOGLE_GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'API_KEY',
  ];

  for (const key of priorityKeys) {
    const val = process.env[key];
    if (isUsableApiKey(val)) {
      return val.trim();
    }
  }

  for (const [key, val] of Object.entries(process.env)) {
    if (/gemini/i.test(key) && !key.startsWith('VITE_') && isUsableApiKey(val)) {
      return val.trim();
    }
  }

  return undefined;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const REPORT_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isHeartOrHealthReport: {
      type: Type.BOOLEAN,
      description: 'True if the uploaded PDF is a medical, cardiac, ECG, Echo, lipid, BP, or general health report.',
    },
    reportTitle: {
      type: Type.STRING,
      description: 'Short clear title of the report in Hindi.',
    },
    overallCondition: {
      type: Type.STRING,
      description: 'Must be one of: good, attention, urgent_review, unreadable.',
    },
    conditionHeadline: {
      type: Type.STRING,
      description: 'One concise Hindi sentence summarizing whether the overall report looks good or needs attention.',
    },
    summaryHindi: {
      type: Type.STRING,
      description: 'Simple, easy-to-understand Hindi summary of the report findings (2 to 4 sentences).',
    },
    findings: {
      type: Type.ARRAY,
      description: 'Extracted health parameters from the PDF (up to 15 key items).',
      items: {
        type: Type.OBJECT,
        properties: {
          parameterName: {
            type: Type.STRING,
            description: 'Name of the test or vital parameter in simple Hindi (with English term if helpful).',
          },
          observedValue: {
            type: Type.STRING,
            description: 'Exact numerical or text value observed in the PDF report.',
          },
          normalRange: {
            type: Type.STRING,
            description: 'Reference normal range shown on the report or standard adult reference.',
          },
          status: {
            type: Type.STRING,
            description: 'Must be one of: good, borderline, bad.',
          },
          explanation: {
            type: Type.STRING,
            description: 'One short simple Hindi sentence explaining what this reading indicates.',
          },
        },
        required: ['parameterName', 'observedValue', 'normalRange', 'status', 'explanation'],
      },
    },
    goodPoints: {
      type: Type.ARRAY,
      description: 'Up to 6 positive/normal observations found in the report in simple Hindi.',
      items: { type: Type.STRING },
    },
    concernPoints: {
      type: Type.ARRAY,
      description: 'Up to 6 observations that are out of normal range or need doctor attention in simple Hindi.',
      items: { type: Type.STRING },
    },
    healthyGuidance: {
      type: Type.ARRAY,
      description: '4 to 6 practical, safe healthy lifestyle guidance tips in simple Hindi tailored to this report.',
      items: { type: Type.STRING },
    },
    doctorQuestions: {
      type: Type.ARRAY,
      description: '2 to 4 helpful questions the patient can ask their doctor during consultation.',
      items: { type: Type.STRING },
    },
  },
  required: [
    'isHeartOrHealthReport',
    'reportTitle',
    'overallCondition',
    'conditionHeadline',
    'summaryHindi',
    'findings',
    'goodPoints',
    'concernPoints',
    'healthyGuidance',
    'doctorQuestions',
  ],
};

async function generateWithRetry(
  client: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  attempts = 2,
  timeoutMs = 30000
) {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const timeoutErr = new Error('Request timed out');
        timeoutErr.name = 'TimeoutError';
        controller.abort(timeoutErr);
        reject(timeoutErr);
      }, timeoutMs);
    });
    try {
      const requestParams: Parameters<GoogleGenAI['models']['generateContent']>[0] = {
        ...params,
        config: {
          ...(params.config ?? {}),
          abortSignal: controller.signal,
        },
      };
      const apiPromise = client.models.generateContent(requestParams);
      apiPromise.catch(() => undefined);
      return await Promise.race([apiPromise, timeoutPromise]);
    } catch (error) {
      lastError = error;
      const errName = error instanceof Error ? error.name : '';
      const msg = error instanceof Error ? error.message : String(error);
      if (
        controller.signal.aborted ||
        errName === 'TimeoutError' ||
        errName === 'AbortError' ||
        msg.includes('TIMEOUT')
      ) {
        const timeoutErr = new Error('Request timed out');
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      }
      const isTransient = msg.includes('503') || msg.includes('500') || msg.includes('429');
      if (!isTransient || i === attempts - 1) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 900 * (i + 1)));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastError;
}

const CHAT_MODEL = 'gemini-4-hydrogen';
const CHAT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

interface RateLimitEntry {
  timestamps: number[];
}

function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  errorMessage: string;
}): express.RequestHandler {
  const hits = new Map<string, RateLimitEntry>();
  let lastCleanup = Date.now();

  return (req, res, next) => {
    const now = Date.now();
    const cutoff = now - options.windowMs;

    if (now - lastCleanup > options.windowMs || hits.size > 1000) {
      for (const [key, entry] of hits.entries()) {
        const recent = entry.timestamps.filter((ts) => ts > cutoff);
        if (recent.length === 0) {
          hits.delete(key);
        } else {
          entry.timestamps = recent;
        }
      }
      lastCleanup = now;
    }

    const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
    const current = hits.get(clientKey) ?? { timestamps: [] };
    const recent = current.timestamps.filter((ts) => ts > cutoff);

    if (recent.length >= options.maxRequests) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: options.errorMessage,
        retryAfterSec,
      });
      return;
    }

    recent.push(now);
    current.timestamps = recent;
    hits.set(clientKey, current);
    next();
  };
}

function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    output?: unknown;
    steps?: unknown;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim().length > 0) {
    return obj.output_text.trim();
  }
  const collectFromModelSteps = (items: unknown): string => {
    if (!Array.isArray(items)) return '';
    const chunks: string[] = [];
    for (let i = items.length - 1; i >= 0; i--) {
      const step = items[i];
      if (!step || typeof step !== 'object') continue;
      const rec = step as { type?: unknown; content?: unknown; text?: unknown };
      if (rec.type === 'user_input') break;
      if (rec.type === 'model_output' && Array.isArray(rec.content)) {
        const textBlocks = rec.content
          .filter(
            (c): c is { type: string; text: string } =>
              Boolean(
                c &&
                  typeof c === 'object' &&
                  (c as { type?: unknown }).type === 'text' &&
                  typeof (c as { text?: unknown }).text === 'string'
              )
          )
          .map((c) => c.text);
        if (textBlocks.length > 0) {
          chunks.unshift(textBlocks.join(''));
        }
      } else if (rec.type === 'text' && typeof rec.text === 'string') {
        chunks.unshift(rec.text);
      }
    }
    return chunks.join('').trim();
  };
  const fromSteps = collectFromModelSteps(obj.steps);
  if (fromSteps) return fromSteps;
  return collectFromModelSteps(obj.output);
}

async function createInteractionWithRetry(
  client: GoogleGenAI,
  params: Parameters<GoogleGenAI['interactions']['create']>[0],
  attempts = 2,
  timeoutMs = 60000
) {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const timeoutErr = new Error('Request timed out');
        timeoutErr.name = 'TimeoutError';
        controller.abort(timeoutErr);
        reject(timeoutErr);
      }, timeoutMs);
    });
    try {
      const apiPromise = client.interactions.create(
        {
          ...params,
          stream: false,
        },
        { signal: controller.signal }
      );
      apiPromise.catch(() => undefined);
      return await Promise.race([apiPromise, timeoutPromise]);
    } catch (error) {
      lastError = error;
      const errName = error instanceof Error ? error.name : '';
      const msg = error instanceof Error ? error.message : String(error);
      if (
        controller.signal.aborted ||
        errName === 'TimeoutError' ||
        errName === 'AbortError' ||
        msg.includes('TIMEOUT')
      ) {
        const timeoutErr = new Error('Request timed out');
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      }
      const isTransient = msg.includes('503') || msg.includes('500') || msg.includes('429');
      if (!isTransient || i === attempts - 1) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 900 * (i + 1)));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '20mb' }));

  const allowedOrigins = new Set<string>([
    'https://appassets.androidplatform.net',
    'https://localhost',
    'capacitor://localhost',
    'http://localhost',
    'https://useful-clover-rc62s.web.app',
    'https://useful-clover-rc62s.firebaseapp.com',
  ]);

  if (process.env.APP_URL) {
    try {
      allowedOrigins.add(new URL(process.env.APP_URL).origin);
    } catch {
      // Ignore invalid APP_URL
    }
  }

  if (process.env.ALLOWED_ORIGINS) {
    for (const raw of process.env.ALLOWED_ORIGINS.split(',')) {
      const cleaned = raw.trim().replace(/\/+$/, '');
      if (cleaned) {
        try {
          allowedOrigins.add(new URL(cleaned).origin);
        } catch {
          // Skip invalid origin entries
        }
      }
    }
  }

  const isAllowedOrigin = (origin: string): boolean => {
  if (origin.includes('androidplatform.net') || origin.startsWith('capacitor://')) return true;
  if (allowedOrigins.has(origin)) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
};
  };

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: Boolean(resolveGeminiApiKey()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/auth/oauth-config', (_req, res) => {
    try {
      const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
      const rawConfig = fs.existsSync(configPath)
        ? (JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { oAuthClientId?: string })
        : {};

      const isGoogleClientId = (val: unknown): val is string =>
        typeof val === 'string' && val.trim().endsWith('.apps.googleusercontent.com');

      // Prioritize explicit new authclient / client ID secret keys first
      const priorityKeys = [
        'AUTH_CLIENT_ID',
        'AUTHCLIENT_ID',
        'AUTHCLIENT',
        'authclient',
        'authclient_id',
        'authClientId',
        'NEW_AUTH_CLIENT_ID',
        'OAUTH_CLIENT_ID',
        'GOOGLE_OAUTH_CLIENT_ID',
        'GOOGLE_CLIENT_ID',
        'Oauthclient',
      ];

      let publicClientIdFromEnv: string | undefined;
      for (const key of priorityKeys) {
        const val = process.env[key];
        if (isGoogleClientId(val)) {
          publicClientIdFromEnv = val.trim();
          break;
        }
      }

      // Case-insensitive fallback scan across env keys matching auth/oauth/client
      if (!publicClientIdFromEnv) {
        for (const [key, val] of Object.entries(process.env)) {
          if (/auth|oauth|client/i.test(key) && isGoogleClientId(val)) {
            publicClientIdFromEnv = val.trim();
            break;
          }
        }
      }

      const clientId = publicClientIdFromEnv || rawConfig.oAuthClientId || '';
      const hasSecret = Object.entries(process.env).some(
        ([key, val]) =>
          /oauth|authclient|client_secret/i.test(key) &&
          typeof val === 'string' &&
          val.trim().length > 0
      );

      res.json({
        clientId,
        hasSecret,
      });
    } catch {
      res.status(500).json({ clientId: '', hasSecret: false });
    }
  });

  app.post('/api/send-emergency-sms', async (req, res) => {
    try {
      const { recipients, message } = req.body ?? {};

      if (!Array.isArray(recipients) || recipients.length === 0) {
        res.status(400).json({ error: 'कम से कम एक मान्य मोबाइल नंबर आवश्यक है।' });
        return;
      }

      const cleanMessage = typeof message === 'string' ? message.trim().slice(0, 1000) : '';
      if (!cleanMessage) {
        res.status(400).json({ error: 'संदेश खाली नहीं हो सकता।' });
        return;
      }

      const cleanPhones = Array.from(
        new Set(
          recipients
            .map((r: unknown) => (typeof r === 'string' ? r.replace(/[^\d+]/g, '').trim() : ''))
            .filter((p: string) => p.length >= 6 && p.length <= 20)
        )
      ).slice(0, 10);

      if (cleanPhones.length === 0) {
        res.status(400).json({ error: 'कोई मान्य मोबाइल नंबर प्राप्त नहीं हुआ।' });
        return;
      }

      const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
      const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
      const twilioFrom = process.env.TWILIO_FROM_NUMBER?.trim();
      const fast2SmsKey = process.env.FAST2SMS_API_KEY?.trim();

      if (twilioSid && twilioToken && twilioFrom) {
        const authHeader = `Basic ${Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64')}`;
        const results = await Promise.all(
          cleanPhones.map(async (to) => {
            const normalizedTo = /^[6-9]\d{9}$/.test(to) ? `+91${to}` : to;
            const body = new URLSearchParams({
              To: normalizedTo,
              From: twilioFrom,
              Body: cleanMessage,
            });
            const resp = await fetch(
              `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
              {
                method: 'POST',
                headers: {
                  Authorization: authHeader,
                  'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: body.toString(),
                signal: AbortSignal.timeout(15000),
              }
            );
            const data = (await resp.json().catch(() => ({}))) as { sid?: string; message?: string };
            return {
              phone: normalizedTo,
              ok: resp.ok,
              sid: data.sid,
              error: resp.ok ? undefined : data.message || `HTTP ${resp.status}`,
            };
          })
        );

        const sentCount = results.filter((r) => r.ok).length;
        res.json({
          configured: true,
          provider: 'twilio',
          sentCount,
          total: cleanPhones.length,
          results,
        });
        return;
      }

      if (fast2SmsKey) {
        const indian10Digit = cleanPhones
          .map((p) => {
            const digits = p.replace(/\D/g, '');
            if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
            if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
            return digits;
          })
          .filter((d) => /^[6-9]\d{9}$/.test(d));

        if (indian10Digit.length === 0) {
          res.status(400).json({
            configured: true,
            provider: 'fast2sms',
            error: 'Fast2SMS के लिए 10 अंकों का भारतीय मोबाइल नंबर आवश्यक है।',
          });
          return;
        }

        const resp = await fetch('https://www.fast2sms.com/dev/bulkV2', {
          method: 'POST',
          headers: {
            authorization: fast2SmsKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            route: 'q',
            message: cleanMessage,
            language: 'unicode',
            numbers: indian10Digit.join(','),
          }),
          signal: AbortSignal.timeout(15000),
        });
        const data = (await resp.json().catch(() => ({}))) as { return?: boolean; message?: string | string[] };
        const ok = resp.ok && Boolean(data.return);
        res.status(ok ? 200 : 502).json({
          configured: true,
          provider: 'fast2sms',
          sentCount: ok ? indian10Digit.length : 0,
          total: indian10Digit.length,
          results: indian10Digit.map((phone) => ({
            phone,
            ok,
            error: ok ? undefined : Array.isArray(data.message) ? data.message.join(', ') : data.message,
          })),
        });
        return;
      }

      res.json({
        configured: false,
        sentCount: 0,
        total: cleanPhones.length,
        results: [],
      });
    } catch (error) {
      console.error('Emergency SMS error:', error);
      const errName = error instanceof Error ? error.name : '';
      if (errName === 'TimeoutError' || errName === 'AbortError') {
        res.status(504).json({ error: 'SMS सेवा से उत्तर मिलने में अधिक समय लगा। कृपया पुनः प्रयास करें।' });
        return;
      }
      res.status(500).json({ error: 'SMS सेवा से संदेश भेजने में त्रुटि हुई।' });
    }
  });

  const chatRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 20,
    errorMessage:
      'बहुत अधिक संदेश भेजे गए हैं। कृपया एक मिनट प्रतीक्षा करके पुनः प्रयास करें।',
  });

  const reportRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 10,
    errorMessage:
      'रिपोर्ट विश्लेषण के लिए बहुत अधिक अनुरोध हो रहे हैं। कृपया कुछ देर बाद पुनः प्रयास करें।',
  });

  app.post('/api/chat', chatRateLimiter, async (req, res) => {
    try {
      const aiClient = getGeminiClient();
      if (!aiClient) {
        res.status(500).json({
          error:
            'सर्वर पर Gemini API कुंजी कॉन्फ़िगर नहीं है। कृपया Settings > Secrets में GEMINI_API_KEY जोड़ें।',
        });
        return;
      }

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
      if (!rawMessage) {
        res.status(400).json({ error: 'कृपया अपना प्रश्न या संदेश लिखें।' });
        return;
      }
      if (rawMessage.length > 2000) {
        res.status(400).json({
          error: 'संदेश 2000 अक्षरों से छोटा होना चाहिए। कृपया इसे थोड़ा संक्षिप्त करें।',
        });
        return;
      }

      const languageMode = body.languageMode === 'hi_en' ? 'hi_en' : 'hi';
      const healthContext =
        typeof body.healthContext === 'string' ? body.healthContext.trim().slice(0, 600) : '';

      const rawHistory = Array.isArray(body.history) ? body.history : [];
      const sanitizedHistory: ChatHistoryTurn[] = rawHistory
        .slice(-16)
        .map((item): ChatHistoryTurn | null => {
          if (!item || typeof item !== 'object') return null;
          const rec = item as { role?: unknown; text?: unknown };
          if (rec.role !== 'user' && rec.role !== 'assistant') return null;
          const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 3000) : '';
          if (!text) return null;
          return { role: rec.role, text };
        })
        .filter((turn): turn is ChatHistoryTurn => turn !== null);

      const languageInstruction =
        languageMode === 'hi_en'
          ? 'Respond primarily in clear, warm Hindi while including helpful English medical terms in parentheses where useful (e.g., रक्तचाप (Blood Pressure)).'
          : 'Respond in clear, warm, simple everyday Hindi (सरल हिन्दी) easy for Indian families and seniors to read on mobile phones.';

      const systemParts = [
        'You are Heart Rakshak AI (हार्ट रक्षक AI), a compassionate, knowledgeable educational health companion built for Indian families.',
        languageInstruction,
        'Guidelines:',
        '1. Give clear, concise, well-structured answers using short paragraphs and clean bullet points so responses read easily on small phone screens.',
        '2. Remember and build naturally on prior messages in the conversation when answering follow-up questions.',
        '3. You provide general health education, lifestyle guidance (diet, walking, stress management, salt intake, BP/HR measurement habits, preparing doctor questions), and help understanding common terms — NEVER claim to provide a medical diagnosis or prescribe/change medications.',
        '4. Emergency safety rule: If the user mentions chest pain/pressure, severe breathlessness, fainting, sudden numbness/weakness, stroke symptoms, or critically high readings (e.g., BP >= 160/100 mmHg, very fast/slow heart rate with symptoms), immediately advise calling India’s emergency helpline 112 and seeking urgent medical care.',
        '5. If asked non-health everyday questions, answer politely and briefly while keeping a helpful tone.',
        '6. Never output fake test results or pretend to inspect files that were not provided.',
      ];

      if (healthContext) {
        systemParts.push(
          `Optional user-shared health snapshot (use gently if relevant, do not assume unmentioned values): ${healthContext}`
        );
      }

      const steps = [
        ...sanitizedHistory.map((turn) =>
          turn.role === 'user'
            ? {
                type: 'user_input' as const,
                content: [{ type: 'text' as const, text: turn.text }],
              }
            : {
                type: 'model_output' as const,
                content: [{ type: 'text' as const, text: turn.text }],
              }
        ),
        {
          type: 'user_input' as const,
          content: [{ type: 'text' as const, text: rawMessage }],
        },
      ];

      let usedModel = CHAT_MODEL;
      let interaction;
      try {
        interaction = await createInteractionWithRetry(
          aiClient,
          {
            model: CHAT_MODEL,
            store: false,
            system_instruction: systemParts.join('\n'),
            generation_config: {
              thinking_level: 'low',
              max_output_tokens: 4096,
            },
            input: steps,
          },
          1,
          20000
        );
      } catch (primaryErr) {
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        const primaryName = primaryErr instanceof Error ? primaryErr.name : '';
        const shouldFallback =
          primaryMsg.includes('503') ||
          primaryMsg.includes('UNAVAILABLE') ||
          primaryMsg.includes('high demand') ||
          primaryMsg.includes('overloaded') ||
          primaryName === 'TimeoutError' ||
          primaryName === 'AbortError';
        if (!shouldFallback) {
          throw primaryErr;
        }
        console.warn(`Primary model ${CHAT_MODEL} busy/slow, retrying with ${CHAT_FALLBACK_MODEL}`);
        usedModel = CHAT_FALLBACK_MODEL;
        interaction = await createInteractionWithRetry(
          aiClient,
          {
            model: CHAT_FALLBACK_MODEL,
            store: false,
            system_instruction: systemParts.join('\n'),
            generation_config: {
              max_output_tokens: 2048,
            },
            input: steps,
          },
          1,
          25000
        );
      }

      const replyText = extractInteractionText(interaction);
      if (!replyText) {
        res.status(502).json({
          error: 'AI से उत्तर प्राप्त नहीं हो सका। कृपया अपना प्रश्न पुनः भेजें।',
        });
        return;
      }

      res.json({
        reply: replyText,
        model: usedModel,
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Gemini chat error:', error);
      const errName = error instanceof Error ? error.name : '';
      const errMsg = error instanceof Error ? error.message : String(error);

      if (errName === 'TimeoutError' || errName === 'AbortError' || errMsg.includes('aborted')) {
        res.status(504).json({
          error: 'AI से उत्तर मिलने में अधिक समय लगा। कृपया इंटरनेट जांचकर पुनः प्रयास करें।',
        });
        return;
      }
      if (
        errMsg.includes('API_KEY_INVALID') ||
        errMsg.includes('API key not valid') ||
        errMsg.includes('PERMISSION_DENIED') ||
        errMsg.includes('401') ||
        errMsg.includes('403')
      ) {
        res.status(403).json({
          error: 'Gemini API कुंजी मान्य नहीं है या अनुमति नहीं है। कृपया .env / Settings > Secrets में GEMINI_API_KEY जाँचें।',
        });
        return;
      }
      if (errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('429')) {
        res.status(429).json({
          error: 'अभी बहुत अधिक अनुरोध हो रहे हैं। कृपया कुछ सेकंड रुककर पुनः प्रयास करें।',
        });
        return;
      }
      if (errMsg.includes('503') || errMsg.includes('UNAVAILABLE') || errMsg.includes('high demand') || errMsg.includes('overloaded')) {
        res.status(503).json({
          error: 'अभी AI सेवा पर अधिक ट्रैफ़िक है। कृपया कुछ सेकंड रुककर पुनः प्रयास करें।',
        });
        return;
      }
      if (errMsg.includes('NOT_FOUND') || errMsg.includes('404')) {
        res.status(502).json({
          error: 'AI सहायक मॉडल अस्थायी रूप से अनुपलब्ध है। कृपया कुछ देर बाद पुनः प्रयास करें।',
        });
        return;
      }
      if (errMsg.includes('fetch failed') || errMsg.includes('ENOTFOUND') || errMsg.includes('ECONNREFUSED')) {
        res.status(502).json({
          error: 'सर्वर से Gemini API तक नेटवर्क कनेक्शन नहीं हो पा रहा है। कृपया इंटरनेट जांचें।',
        });
        return;
      }
      res.status(500).json({
        error: 'AI से जुड़ने में समस्या आई। कृपया पुनः प्रयास करें।',
      });
    }
  });

  app.post('/api/analyze-report', reportRateLimiter, async (req, res) => {
    try {
      const aiClient = getGeminiClient();
      if (!aiClient) {
        res.status(500).json({
          error: 'सर्वर पर Gemini API कुंजी कॉन्फ़िगर नहीं है। कृपया Settings > Secrets की जाँच करें।',
        });
        return;
      }

      const { fileName, mimeType, base64Data, languageMode } = req.body ?? {};

      if (typeof base64Data !== 'string' || base64Data.length === 0) {
        res.status(400).json({ error: 'कृपया एक मान्य PDF या रिपोर्ट की फोटो अपलोड करें।' });
        return;
      }

      const rawMime = typeof mimeType === 'string' ? mimeType.toLowerCase().trim() : '';
      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const ALLOWED_MIMES = new Set([
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/heic',
        'image/heif',
      ]);

      if (!ALLOWED_MIMES.has(normalizedMime)) {
        res.status(400).json({
          error: 'केवल PDF (.pdf) या रिपोर्ट की फोटो (JPG, PNG, WebP) ही स्वीकार की जाती है।',
        });
        return;
      }

      const approxBytes = Math.ceil((base64Data.length * 3) / 4);
      if (approxBytes > 10 * 1024 * 1024) {
        res.status(400).json({
          error: 'फ़ाइल का आकार 10 MB से कम होना चाहिए। कृपया छोटी फ़ाइल या फोटो अपलोड करें।',
        });
        return;
      }

      const bilingualHint =
        languageMode === 'hi_en'
          ? 'Use simple Hindi while including clear English medical terms in parentheses where helpful.'
          : 'Write in warm, clear, simple everyday Hindi (सरल हिन्दी) easy for Indian families and seniors to understand.';

      const systemInstruction = [
        'You are a careful, compassionate educational health report analyzer for Heart Rakshak AI.',
        'Your job is to read the uploaded PDF or photographed image of a medical/heart report accurately and explain it clearly.',
        bilingualHint,
        'Strict accuracy rules:',
        '1. ONLY report measurements, lab values, and impressions that are actually visible in the uploaded PDF or image.',
        '2. NEVER invent, estimate, or hallucinate any lab values or diagnoses not visible in the document or photo.',
        '3. If the PDF/image is blurry, unreadable, or NOT a medical or health report (e.g. a selfie, bill, ticket, or blank page), set isHeartOrHealthReport to false and overallCondition to "unreadable", and clearly explain this in summaryHindi (asking for a clearer photo if blurry).',
        '4. Classify overallCondition strictly as one of: "good" (all key parameters normal), "attention" (mild/borderline abnormalities), "urgent_review" (critical, severe, or high-risk abnormal findings such as critically elevated blood pressure >=160/100, severe tachycardia/bradycardia, ischemia/ST-changes/infarction, low ejection fraction <40%, elevated cardiac enzymes/troponin, or multiple high-risk abnormal values needing urgent medical attention), or "unreadable".',
        '5. Classify each extracted finding status strictly as "good", "borderline", or "bad".',
        '6. Provide practical, safe healthy lifestyle guidance (diet, reduced salt/saturated fat, walking, hydration, sleep, medication adherence with doctor advice, and calling 112 in acute chest pain/breathlessness emergencies).',
        '7. Keep lengths concise and structured: summaryHindi under 1500 chars, at most 15 findings, and at most 6 items each in goodPoints, concernPoints, healthyGuidance, and doctorQuestions.',
        '8. Remind gently that this is educational guidance and not a substitute for a qualified doctor.',
      ].join('\n');

      const sourceLabel = normalizedMime === 'application/pdf' ? 'PDF' : 'image';
      const promptText = `Analyze the attached ${sourceLabel} heart/health report named "${String(fileName || 'report').slice(0, 120)}". Extract the key metrics, classify good vs bad/concerning values, assess overall condition, and provide healthy lifestyle guidance in Hindi.`;

      const reportContents = {
        parts: [
          {
            inlineData: {
              mimeType: normalizedMime,
              data: base64Data,
            },
          },
          { text: promptText },
        ],
      };

      const reportConfig = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: REPORT_ANALYSIS_SCHEMA,
      };

      let usedReportModel = CHAT_MODEL;
      let response;
      try {
        response = await generateWithRetry(
          aiClient,
          {
            model: CHAT_MODEL,
            contents: reportContents,
            config: reportConfig,
          },
          1,
          25000
        );
      } catch (primaryErr) {
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        const primaryName = primaryErr instanceof Error ? primaryErr.name : '';
        const shouldFallback =
          primaryMsg.includes('503') ||
          primaryMsg.includes('UNAVAILABLE') ||
          primaryMsg.includes('high demand') ||
          primaryMsg.includes('overloaded') ||
          primaryName === 'TimeoutError' ||
          primaryName === 'AbortError';
        if (!shouldFallback) {
          throw primaryErr;
        }
        console.warn(
          `Report model ${CHAT_MODEL} busy/slow, retrying with ${CHAT_FALLBACK_MODEL}`
        );
        usedReportModel = CHAT_FALLBACK_MODEL;
        response = await generateWithRetry(
          aiClient,
          {
            model: CHAT_FALLBACK_MODEL,
            contents: reportContents,
            config: reportConfig,
          },
          1,
          30000
        );
      }

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          error: 'AI से रिपोर्ट विश्लेषण प्राप्त नहीं हो सका। कृपया पुनः प्रयास करें।',
        });
        return;
      }

      const cleanedText = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(cleanedText) as Record<string, unknown>;
      } catch {
        const firstBrace = cleanedText.indexOf('{');
        const lastBrace = cleanedText.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          try {
            parsed = JSON.parse(cleanedText.slice(firstBrace, lastBrace + 1)) as Record<
              string,
              unknown
            >;
          } catch {
            res.status(502).json({
              error: 'AI से प्राप्त रिपोर्ट प्रारूप स्पष्ट नहीं था। कृपया पुनः प्रयास करें।',
            });
            return;
          }
        } else {
          res.status(502).json({
            error: 'AI से प्राप्त रिपोर्ट प्रारूप स्पष्ट नहीं था। कृपया पुनः प्रयास करें।',
          });
          return;
        }
      }

      // Sanitize and normalize arrays/enum strings
      const allowedConditions = ['good', 'attention', 'urgent_review', 'unreadable'];
      const allowedStatuses = ['good', 'borderline', 'bad'];

      const reportTitle =
        String(parsed.reportTitle || '').trim().slice(0, 160) || 'स्वास्थ्य रिपोर्ट विश्लेषण';
      const conditionHeadline =
        String(parsed.conditionHeadline || '').trim().slice(0, 300) ||
        'रिपोर्ट का प्रारंभिक विश्लेषण तैयार है।';
      const summaryHindi =
        String(parsed.summaryHindi || '').trim().slice(0, 2000) || conditionHeadline;

      const sanitizeStringList = (arr: unknown, maxItems: number, maxLen: number): string[] =>
        Array.isArray(arr)
          ? arr
              .map((s) => String(s ?? '').trim().slice(0, maxLen))
              .filter((s) => s.length > 0)
              .slice(0, maxItems)
          : [];

      const normalized = {
        isHeartOrHealthReport: Boolean(parsed.isHeartOrHealthReport),
        reportTitle,
        overallCondition: allowedConditions.includes(String(parsed.overallCondition))
          ? String(parsed.overallCondition)
          : 'attention',
        conditionHeadline,
        summaryHindi,
        findings: Array.isArray(parsed.findings)
          ? parsed.findings.slice(0, 15).map((item: unknown) => {
              const f = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
              return {
                parameterName: String(f.parameterName || '').trim().slice(0, 120) || 'जांच मान',
                observedValue: String(f.observedValue || '').trim().slice(0, 80) || '—',
                normalRange: String(f.normalRange || '').trim().slice(0, 80) || '—',
                status: allowedStatuses.includes(String(f.status)) ? String(f.status) : 'borderline',
                explanation: String(f.explanation || '').trim().slice(0, 240),
              };
            })
          : [],
        goodPoints: sanitizeStringList(parsed.goodPoints, 8, 240),
        concernPoints: sanitizeStringList(parsed.concernPoints, 8, 240),
        healthyGuidance: sanitizeStringList(parsed.healthyGuidance, 8, 260),
        doctorQuestions: sanitizeStringList(parsed.doctorQuestions, 6, 240),
      };

      res.json({ analysis: normalized, model: usedReportModel });
    } catch (error) {
      console.error('Report analysis error:', error);
      const errName = error instanceof Error ? error.name : '';
      const errMsg = error instanceof Error ? error.message : String(error);

      if (errName === 'TimeoutError' || errName === 'AbortError' || errMsg.includes('aborted')) {
        res.status(504).json({
          error: 'रिपोर्ट विश्लेषण में अधिक समय लगा। कृपया इंटरनेट जांचकर पुनः प्रयास करें।',
        });
        return;
      }
      if (
        errMsg.includes('API_KEY_INVALID') ||
        errMsg.includes('API key not valid') ||
        errMsg.includes('PERMISSION_DENIED') ||
        errMsg.includes('401') ||
        errMsg.includes('403')
      ) {
        res.status(403).json({
          error:
            'Gemini API कुंजी मान्य नहीं है। कृपया .env / Settings > Secrets में जाकर अपनी API कुंजी जांचें।',
        });
        return;
      }
      if (errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('429')) {
        res.status(429).json({
          error: 'अभी बहुत अधिक अनुरोध हो रहे हैं। कृपया कुछ सेकंड प्रतीक्षा करके पुनः प्रयास करें।',
        });
        return;
      }
      if (
        errMsg.includes('503') ||
        errMsg.includes('UNAVAILABLE') ||
        errMsg.includes('high demand') ||
        errMsg.includes('overloaded')
      ) {
        res.status(503).json({
          error: 'अभी AI रिपोर्ट सेवा पर अधिक ट्रैफ़िक है। कृपया कुछ सेकंड रुककर पुनः प्रयास करें।',
        });
        return;
      }
      if (errMsg.includes('NOT_FOUND') || errMsg.includes('404')) {
        res.status(502).json({
          error: 'AI रिपोर्ट विश्लेषण सेवा अस्थायी रूप से अनुपलब्ध है। कृपया कुछ देर बाद पुनः प्रयास करें।',
        });
        return;
      }
      if (errMsg.includes('fetch failed') || errMsg.includes('ENOTFOUND') || errMsg.includes('ECONNREFUSED')) {
        res.status(502).json({
          error: 'सर्वर से Gemini API तक नेटवर्क कनेक्शन नहीं हो पा रहा है। कृपया इंटरनेट जांचें।',
        });
        return;
      }

      res.status(500).json({
        error: 'PDF रिपोर्ट का विश्लेषण करने में समस्या आई। कृपया स्पष्ट PDF अपलोड करके पुनः प्रयास करें।',
      });
    }
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api')) {
        const status =
          typeof err === 'object' && err !== null && 'status' in err
            ? Number((err as { status?: unknown }).status)
            : 400;
        if (err instanceof SyntaxError || status === 400) {
          res.status(400).json({ error: 'अमान्य JSON अनुरोध डेटा प्राप्त हुआ।' });
          return;
        }
        if (status === 413) {
          res.status(413).json({ error: 'अपलोड डेटा की सीमा (20 MB) से अधिक है।' });
          return;
        }
        res.status(500).json({ error: 'सर्वर अनुरोध संसाधित करने में त्रुटि हुई।' });
        return;
      }
      next(err);
    }
  );

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const aiStatus = resolveGeminiApiKey() ? 'configured' : 'missing';
    console.log(`Heart Rakshak AI server listening on http://0.0.0.0:${PORT} (Gemini API: ${aiStatus})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
