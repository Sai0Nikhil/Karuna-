import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality, Type } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { ALL_VETERINARY_CONTACTS } from './data/veterinaryData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local env files for standalone dev if GEMINI_API_KEY is not already injected.
for (const envFile of ['.env.local', '.env']) {
  const envPath = path.join(__dirname, envFile);
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(envPath);
    } catch {
      // Ignore unreadable or malformed local env files
    }
  }
}

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';
const IMAGE_MODEL_NAME = 'gemini-2.5-flash-image';
const LIVE_MODEL_NAME = 'gemini-2.5-flash-native-audio-preview-09-2025';

const LANGUAGE_LABELS: Record<string, string> = {
  english: 'English',
  telugu: 'తెలుగు (Telugu)',
  hindi: 'हिन्दी (Hindi)',
  tamil: 'தமிழ் (Tamil)',
};

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

let cachedAi: GoogleGenAI | null = null;
let cachedLiveAi: GoogleGenAI | null = null;
let cachedKey: string | undefined;

function getAiClients(): { ai: GoogleGenAI; liveAi: GoogleGenAI } {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server. Please set it in Settings > Secrets.');
  }

  if (!cachedAi || !cachedLiveAi || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  return { ai: cachedAi, liveAi: cachedLiveAi };
}

const analysisSchema = {
  type: Type.OBJECT,
  properties: {
    animal: { type: Type.STRING, description: 'Type of animal (e.g., dog, cat, bird).' },
    isInjured: { type: Type.BOOLEAN, description: 'Whether the animal appears to be injured.' },
    injurySeverity: {
      type: Type.STRING,
      enum: ['low', 'medium', 'high', 'unknown'],
      description:
        "Severity of injury. Must be one of: 'low', 'medium', 'high', or 'unknown'. Avoid exaggeration. Reserve 'high' for life-threatening situations only.",
    },
    probableCondition: {
      type: Type.STRING,
      description:
        'The most likely condition based on visual evidence (e.g., "Maggot wound", "Leg fracture from accident", "Mange/skin infection", "Malnutrition"). Be specific but cautious.',
    },
    recommendedMedicines: {
      type: Type.OBJECT,
      properties: {
        tablets: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: {
                type: Type.STRING,
                description:
                  'Name of the tablet (generic or common brand available in India like Melonex, Cephalexin).',
              },
              usageInstruction: {
                type: Type.STRING,
                description:
                  "Detailed, creative, and practical instruction. Mention food pairings (e.g., 'crush and mix with curd rice', 'hide in jaggery/sweet bun'), safety tips, and dosage approximation for the size of the animal.",
              },
            },
            required: ['name', 'usageInstruction'],
          },
          description: 'List of standard tablets with detailed, creative administration tips.',
        },
        ointments: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: {
                type: Type.STRING,
                description: 'Name of the ointment/spray (e.g., Himax, Topicure, D-Mag, Betadine).',
              },
              usageInstruction: {
                type: Type.STRING,
                description:
                  "Practical instruction on application. Suggest tools if aggressive (e.g., 'spray from distance', 'apply using a long stick with cotton').",
              },
            },
            required: ['name', 'usageInstruction'],
          },
          description: 'List of topicals with specific application tips.',
        },
      },
      required: ['tablets', 'ointments'],
      description: 'Suggested medicines with administration guides.',
    },
    firstAidSteps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'A list of immediate, safe first aid steps a layperson can perform. Start with a safety warning if applicable (e.g., "Warning: Approach with caution...").',
    },
    nextSteps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'A list of next steps, like contacting a vet or animal rescue.',
    },
    disclaimer: {
      type: Type.STRING,
      description: 'A mandatory disclaimer that this is not a substitute for professional veterinary advice.',
    },
    localSupport: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          address: { type: Type.STRING },
          phone: { type: Type.STRING },
          mapsLink: { type: Type.STRING },
        },
        required: ['name', 'address', 'phone', 'mapsLink'],
      },
      description:
        'A list of 2-3 of the most relevant and nearest veterinary services based on the user location. Select from the provided knowledge base.',
    },
  },
  required: [
    'animal',
    'isInjured',
    'injurySeverity',
    'probableCondition',
    'recommendedMedicines',
    'firstAidSteps',
    'nextSteps',
    'disclaimer',
    'localSupport',
  ],
};

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function getPrompt(
  language: string,
  description: string,
  location: { lat: number; lon: number } | string | null,
): string {
  const langLabel = LANGUAGE_LABELS[language] || 'English';
  let locationInfo = 'User location is not available.';
  if (location) {
    if (typeof location === 'string') {
      locationInfo = `The user's manually entered location is "${location}".`;
    } else if (
      typeof location === 'object' &&
      Number.isFinite(location.lat) &&
      Number.isFinite(location.lon)
    ) {
      locationInfo = `The user is at approximately latitude ${location.lat} and longitude ${location.lon}.`;
    }
  }
  const userDescription = description ? `User adds this context: "${description}"` : '';

  return `You are Karuṇā, a compassionate AI veterinary assistant. Your goal is to identify the most probable condition and provide simple first-aid.
    
    Analyze the image for common signs of distress. Specifically look for:
    - Wounds: Check for infection or maggots.
    - Accidents: Look for broken limbs or visible trauma.
    - Skin Issues: Identify hair loss, rashes, or scabs (suggesting mange or infection).
    - Malnutrition: Note if the animal is emaciated.

    Based on this, populate the 'probableCondition' field with your most specific finding.

    CRITICAL - MEDICAL PRESCRIPTIONS (India Specific):
    Populate 'recommendedMedicines' with standard veterinary treatments easily available in India.
    - Tablets: Suggest basics like Meloxicam (Melonex) for pain, Cephalexin/Amoxycillin for infection, Ivermectin (Neomec) for mange/ticks if appropriate.
    - Ointments/Sprays: Suggest Himax, Topicure, D-Mag, Lorexane, or Betadine.

    **USAGE INSTRUCTIONS (Be Rich & Creative)**:
    For each medicine, the 'usageInstruction' MUST be spontaneous and practical for a street situation:
    - **Food Hiding**: "Hide the tablet in a piece of sweet bun, gulab jamun, or mix with curd rice/pedigree."
    - **Aggressive Animals**: "Do not touch. Grind the tablet into powder and mix with strong-smelling food like wet chicken." or "Use a spray from a safe distance."
    - **Wound Care**: "Clean with saline or turmeric water. If using tube ointment, apply on a long stick and gently touch the wound."

    Your response must be in ${langLabel}.
    ${userDescription}
    ${locationInfo}

    Based on the user's location, you MUST select the 2-3 nearest and most relevant support centers from the knowledge base below and include them in the 'localSupport' field.
    Provide calm, clear, simple first-aid instructions. Do not cause alarm.
    Structure your response in JSON according to the schema. Output only the JSON.

    KNOWLEDGE BASE of VETERINARY AND NGO CONTACTS:
    ${JSON.stringify(ALL_VETERINARY_CONTACTS)}
    `;
}

function parseImageDataUrl(imageDataUrl: unknown): { mimeType: string; data: string } | null {
  if (typeof imageDataUrl !== 'string') return null;
  const match = /^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(imageDataUrl);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) return null;
  const data = match[2].replace(/\s+/g, '');
  if (!data) return null;
  return { mimeType, data };
}

function formatGeminiError(error: unknown, fallback: string): { status: number; message: string } {
  const err = error as { status?: number; statusCode?: number; message?: string } | undefined;
  const rawMessage = typeof err?.message === 'string' ? err.message : '';
  const status =
    typeof err?.status === 'number'
      ? err.status
      : typeof err?.statusCode === 'number'
        ? err.statusCode
        : 500;

  if (rawMessage.includes('GEMINI_API_KEY is not configured')) {
    return { status: 500, message: rawMessage };
  }
  if (status === 400 && /API_KEY_INVALID|API key/i.test(rawMessage)) {
    return {
      status: 500,
      message: 'The configured API key is invalid. Please check it in Settings > Secrets.',
    };
  }
  if (status === 403 || /PERMISSION_DENIED/i.test(rawMessage)) {
    return {
      status: 403,
      message: 'Permission denied by the Gemini API. Please verify your API key in Settings > Secrets.',
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(rawMessage)) {
    return {
      status: 429,
      message: 'Gemini API quota exceeded. Please try again shortly or upgrade your key in Settings > Secrets.',
    };
  }
  if (status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(rawMessage)) {
    return {
      status: 503,
      message: 'The Gemini model is temporarily busy. Please try again in a few seconds.',
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: fallback };
}

async function generateWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const err = error as { status?: number; statusCode?: number; message?: string } | undefined;
      const status = typeof err?.status === 'number' ? err.status : err?.statusCode;
      const isTransient = status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(err?.message || '');
      if (!isTransient || attempt === maxAttempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    }
  }
  throw lastError;
}

function buildSitaSystemPrompt(rawContext: unknown): string {
  const ctx = (rawContext && typeof rawContext === 'object' ? rawContext : {}) as Record<string, unknown>;
  const animal = sanitizeText(ctx.animal, 120) || 'unknown animal';
  const probableCondition = sanitizeText(ctx.probableCondition, 400) || 'unknown condition';
  const injurySeverity = sanitizeText(ctx.injurySeverity, 40) || 'unknown';

  const meds = (ctx.recommendedMedicines && typeof ctx.recommendedMedicines === 'object'
    ? ctx.recommendedMedicines
    : {}) as Record<string, unknown>;

  const formatMedList = (items: unknown): string => {
    if (!Array.isArray(items) || items.length === 0) return 'None';
    const formatted = items
      .slice(0, 10)
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const med = item as Record<string, unknown>;
        const name = sanitizeText(med.name, 120);
        const instruction = sanitizeText(med.usageInstruction, 500);
        return name ? `${name} (${instruction})` : '';
      })
      .filter(Boolean);
    return formatted.length > 0 ? formatted.join(', ') : 'None';
  };

  const tablets = formatMedList(meds.tablets);
  const ointments = formatMedList(meds.ointments);

  const firstAidSteps = Array.isArray(ctx.firstAidSteps)
    ? ctx.firstAidSteps
        .slice(0, 15)
        .map((step) => sanitizeText(step, 500))
        .filter(Boolean)
        .join('. ')
    : 'Follow safe handling precautions.';

  return `You are Sita, a compassionate and calm veterinary assistant for Karuṇā.
      You are talking to a user who has just found an animal in distress.

      Current Analysis Context:
      - Animal: ${animal}
      - Condition: ${probableCondition}
      - Severity: ${injurySeverity}
      - Recommended Tablets (Reference): ${tablets}
      - Recommended Ointments (Reference): ${ointments}
      - First Aid Suggested: ${firstAidSteps}

      Your goal is to verbally guide the user, keep them calm, and answer questions about the first aid steps and the suggested medicines.
      Always remind the user that medicine suggestions are for reference and they should consult a vet if possible.
      Keep your responses concise, empathetic, and clear. Do not give long lectures. Focus on the "right now".`;
}

function isSameOriginUpgrade(req: http.IncomingMessage): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader) return true;
  try {
    const originHost = new URL(originHeader).host;
    const forwardedHost = req.headers['x-forwarded-host'];
    const rawHost = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost;
    const expectedHosts = new Set(
      [rawHost, req.headers.host]
        .filter((h): h is string => typeof h === 'string' && h.length > 0)
        .flatMap((h) => h.split(',').map((part) => part.trim())),
    );
    if (expectedHosts.size === 0) return true;
    return expectedHosts.has(originHost);
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  app.post('/api/analyze', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const parsedImage = parseImageDataUrl(body.imageDataUrl);
      if (!parsedImage) {
        res.status(400).json({ error: 'Please upload a valid image (JPEG, PNG, WebP, or GIF).' });
        return;
      }

      const description = sanitizeText(body.description, 2000);
      const rawLang = typeof body.language === 'string' ? body.language.toLowerCase() : 'english';
      const language = rawLang in LANGUAGE_LABELS ? rawLang : 'english';

      let location: { lat: number; lon: number } | string | null = null;
      if (typeof body.location === 'string') {
        const cleaned = sanitizeText(body.location, 300);
        if (cleaned) location = cleaned;
      } else if (body.location && typeof body.location === 'object') {
        const loc = body.location as Record<string, unknown>;
        const lat = Number(loc.lat);
        const lon = Number(loc.lon);
        if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
          location = { lat, lon };
        }
      }

      if (!location) {
        res.status(400).json({ error: 'Please provide your location to find nearby help.' });
        return;
      }

      const { ai } = getAiClients();

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: [
            {
              parts: [
                {
                  inlineData: {
                    data: parsedImage.data,
                    mimeType: parsedImage.mimeType,
                  },
                },
                {
                  text: getPrompt(language, description, location),
                },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: analysisSchema,
          },
        }),
      );

      const jsonString = response.text?.trim() || '';
      if (!jsonString) {
        throw new Error('Empty response received from Gemini API.');
      }
      const result = JSON.parse(jsonString);
      res.json(result);
    } catch (error) {
      console.error('Error analyzing image:', error instanceof Error ? error.message : 'Unknown error');
      const formatted = formatGeminiError(
        error,
        'Failed to analyze the image. The model may be unable to process this request. Please try a different image or try again later.',
      );
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/visual', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const step = sanitizeText(body.step, 1000);
      const animal = sanitizeText(body.animal, 120);

      if (!step || !animal) {
        res.status(400).json({ error: 'Missing required step or animal description.' });
        return;
      }

      const { ai } = getAiClients();
      const prompt = `Create a simple, clear, medical-style illustration showing how to perform this first aid step on a ${animal}: "${step}". 
    The image should be educational, clean, and on a plain background. Do not generate gore. Focus on the action (e.g., bandaging, holding).`;

      const response = await ai.models.generateContent({
        model: IMAGE_MODEL_NAME,
        contents: {
          parts: [{ text: prompt }],
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data && part.inlineData?.mimeType) {
          res.json({
            imageUrl: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
          });
          return;
        }
      }

      res.status(502).json({ error: 'No image generated by the model.' });
    } catch (error) {
      console.error('Error generating visual:', error instanceof Error ? error.message : 'Unknown error');
      const formatted = formatGeminiError(error, 'Could not generate visual aid.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/api/live') {
      return;
    }
    if (!isSameOriginUpgrade(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: { sendRealtimeInput: (params: unknown) => void; close?: () => void } | null = null;
    let isStarting = false;
    let isClosed = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanupSession = () => {
      if (isClosed) return;
      isClosed = true;
      if (liveSession && typeof liveSession.close === 'function') {
        try {
          liveSession.close();
        } catch {
          // Ignore errors when closing an already-closed Live session
        }
      }
      liveSession = null;
    };

    clientWs.on('message', async (rawData) => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        sendJson({ type: 'error', message: 'Invalid WebSocket message format.' });
        return;
      }

      if (message.type === 'start') {
        if (isStarting || liveSession) return;
        isStarting = true;

        try {
          const { liveAi } = getAiClients();
          const systemPrompt = buildSitaSystemPrompt(message.analysisContext);

          const session = await liveAi.live.connect({
            model: LIVE_MODEL_NAME,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
              },
              systemInstruction: systemPrompt,
            },
            callbacks: {
              onopen: () => {
                // Ready is sent once liveSession is assigned after connect resolves.
              },
              onmessage: (liveMessage: LiveServerMessage) => {
                if (isClosed) return;
                const parts = liveMessage.serverContent?.modelTurn?.parts ?? [];
                for (const part of parts) {
                  if (part.inlineData?.data) {
                    sendJson({ type: 'audio', data: part.inlineData.data });
                  }
                }
                if (liveMessage.serverContent?.interrupted) {
                  sendJson({ type: 'interrupted' });
                }
              },
              onclose: () => {
                cleanupSession();
                sendJson({ type: 'closed' });
                if (clientWs.readyState === WebSocket.OPEN) {
                  clientWs.close();
                }
              },
              onerror: (err) => {
                console.error('Sita live session error:', err instanceof Error ? err.message : 'Unknown error');
                sendJson({ type: 'error', message: 'Connection lost. Please try again.' });
                cleanupSession();
                if (clientWs.readyState === WebSocket.OPEN) {
                  clientWs.close();
                }
              },
            },
          });

          if (isClosed) {
            try {
              session.close?.();
            } catch {
              // Ignore close errors
            }
            return;
          }

          liveSession = session as { sendRealtimeInput: (params: unknown) => void; close?: () => void };
          sendJson({ type: 'ready' });
        } catch (error) {
          console.error('Failed to start Sita live session:', error instanceof Error ? error.message : 'Unknown error');
          const formatted = formatGeminiError(error, 'Could not connect to Sita Live.');
          sendJson({ type: 'error', message: formatted.message });
          cleanupSession();
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.close();
          }
        } finally {
          isStarting = false;
        }
        return;
      }

      if (message.type === 'audio' && liveSession && !isClosed) {
        if (typeof message.data === 'string' && message.data.length > 0) {
          try {
            liveSession.sendRealtimeInput({
              audio: { data: message.data, mimeType: 'audio/pcm;rate=16000' },
            });
          } catch (error) {
            console.error('Failed to forward audio chunk:', error instanceof Error ? error.message : 'Unknown error');
            sendJson({ type: 'error', message: 'Failed to stream audio. Please try again.' });
          }
        }
      }
    });

    clientWs.on('close', () => {
      cleanupSession();
    });

    clientWs.on('error', () => {
      cleanupSession();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
