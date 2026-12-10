import cors from 'cors';
import { randomUUID } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { config } from './config.js';
import { createDatabase, deleteAllChecks, getCheck, getRecentChecks, saveCheck } from './db.js';
import { analyzeImage, ImageRequestError, sanitizeImage } from './engines/imageEngine.js';
import { analyzeMessage } from './engines/messageEngine.js';
import { analyzeUrl } from './engines/urlEngine.js';

const checkRequestSchema = z.object({
  type: z.enum(['url', 'message']),
  content: z.string().min(1).max(5000),
  uiLanguage: z.enum(config.SUPPORTED_LANGUAGES).default('en'),
}).strict();

const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const imageRequestSchema = z.object({
  uiLanguage: z.enum(config.SUPPORTED_LANGUAGES).default('en'),
});
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) {
      callback(new ImageRequestError(415, 'Only PNG, JPEG, and WebP images are supported.'));
      return;
    }
    callback(null, true);
  },
});
const EMPTY_IMAGE_TEXT_ERROR = 'We could not read any text in this image. Try a sharper screenshot.';

const SHARE_DISCLAIMER = "This is an automated estimate, not a guarantee. When in doubt, don't click, don't share codes, and contact the organization directly through its official number or site.";

function verdictForScore(score) {
  if (score >= 70) return 'likely_scam';
  if (score >= 30) return 'suspicious';
  return 'safe';
}

function createCheckResult(type, engineResult) {
  if (type === 'message') {
    const ai = engineResult.aiResult;
    return {
      score: engineResult.combined.score,
      verdict: engineResult.combined.verdict,
      flags: engineResult.combined.flags,
      scamType: ai?.scam_type ?? null,
      explanation: ai?.explanation
        ?? engineResult.note
        ?? 'The message was assessed using automated rules.',
      recommendedActions: ai?.recommended_actions
        ?? ['Do not share personal or financial information unless you have verified the request.'],
    };
  }

  const score = engineResult.score;
  return {
    score,
    verdict: verdictForScore(score),
    flags: engineResult.flags,
    scamType: null,
    explanation: score === 0
      ? 'No URL risk indicators were detected by the automated checks.'
      : 'This URL has characteristics that may be associated with scams. Verify it independently before proceeding.',
    recommendedActions: score === 0
      ? ['Check that the domain is the one you intended to visit.']
      : ['Do not enter personal or payment information until you verify the destination independently.'],
  };
}

function extractVisibleUrls(visibleLinks) {
  const candidates = visibleLinks.flatMap((description) => {
    const matches = description.match(/(?:https?:\/\/|www\.)[^\s<>"']+/gi) ?? [];
    if (matches.length > 0) return matches;
    return /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#][^\s]*)?$/i.test(description)
      ? [description]
      : [];
  });

  return [...new Set(candidates
    .map((link) => link.replace(/[),.;!?]+$/, ''))
    .filter(Boolean)
    .map((link) => (/^https?:\/\//i.test(link) ? link : `https://${link}`)))];
}

export function createApp({
  database = createDatabase(),
  urlAnalyzer = analyzeUrl,
  messageAnalyzer = analyzeMessage,
  imageAnalyzer = analyzeImage,
  settings = config,
  rateLimitOptions = {},
  imageRateLimitOptions = {},
} = {}) {
  const app = express();
  app.set('trust proxy', 1);

  if (!settings.HISTORY_ENABLED) {
    deleteAllChecks(database);
  }

  app.use(helmet());
  const allowedOrigins = Array.isArray(settings.CORS_ORIGIN)
    ? settings.CORS_ORIGIN
    : settings.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean);
  app.use(cors({ origin: allowedOrigins }));
  app.use(express.json({ limit: '40kb' }));

  app.get('/', (_request, response) => {
    if (process.env.NODE_ENV !== 'production') {
      response.redirect(302, 'http://localhost:5173');
      return;
    }

    response.json({
      name: 'ScamShield AI API',
      health: '/api/health',
    });
  });

  app.get('/api/config', (_request, response) => {
    response.json({
      historyEnabled: settings.HISTORY_ENABLED,
      reportScamUrl: settings.REPORT_SCAM_URL || null,
    });
  });

  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok' });
  });

  app.post(
    '/api/check',
    rateLimit({
      windowMs: 60_000,
      limit: 20,
      standardHeaders: true,
      legacyHeaders: false,
      ...rateLimitOptions,
    }),
    async (request, response, next) => {
      const input = checkRequestSchema.safeParse(request.body);
      if (!input.success) {
        response.status(400).json({
          error: 'Invalid request body.',
          details: input.error.flatten().fieldErrors,
        });
        return;
      }

      try {
        const { type, content, uiLanguage } = input.data;
        const engineResult = type === 'url'
          ? urlAnalyzer(content)
          : await messageAnalyzer(content, uiLanguage);
        const result = createCheckResult(type, engineResult);
        const id = randomUUID();
        const createdAt = new Date().toISOString();
        const check = { id, type, ...result, createdAt };

        if (settings.HISTORY_ENABLED) {
          saveCheck(database, {
            id,
            type,
            contentPreview: content.slice(0, 100),
            result: check,
            createdAt,
          });
        }
        response.status(201).json(check);
      } catch (error) {
        next(error);
      }
    },
  );

  app.post(
    '/api/check/image',
    rateLimit({
      windowMs: 60_000,
      limit: 5,
      standardHeaders: true,
      legacyHeaders: false,
      ...imageRateLimitOptions,
    }),
    imageUpload.single('image'),
    async (request, response, next) => {
      if (!request.file) {
        response.status(400).json({ error: 'Choose an image to check.' });
        return;
      }
      const requestInput = imageRequestSchema.safeParse(request.body);
      if (!requestInput.success) {
        response.status(400).json({ error: 'Choose a supported display language.' });
        return;
      }

      try {
        const { buffer, mediaType } = await sanitizeImage(request.file.buffer, request.file.mimetype);
        const extraction = await imageAnalyzer(buffer, mediaType, requestInput.data.uiLanguage);
        const extractedText = extraction.extracted_text.trim();
        if (!extractedText) {
          response.status(422).json({ error: EMPTY_IMAGE_TEXT_ERROR });
          return;
        }

        const messageResult = await messageAnalyzer(extractedText, requestInput.data.uiLanguage);
        const visibleUrls = extractVisibleUrls(extraction.visible_links.map((link) => link.trim()));
        const urlResults = visibleUrls.map((link) => urlAnalyzer(link));
        const highestUrlScore = Math.max(0, ...urlResults.map(({ score }) => score));
        const result = createCheckResult('message', messageResult);
        const score = Math.max(result.score, highestUrlScore);
        const urlFlags = urlResults.flatMap(({ flags: linkFlags }) => linkFlags);
        const flags = [
          ...result.flags,
          ...urlFlags,
        ];
        const urlRiskDominates = highestUrlScore > result.score;
        const createdAt = new Date().toISOString();
        const id = randomUUID();
        const check = {
          id,
          type: 'message',
          ...result,
          score,
          verdict: verdictForScore(score),
          flags,
          explanation: urlRiskDominates
            ? 'One or more links visible in the image have risk indicators. Verify the destination independently before proceeding.'
            : result.explanation,
          recommendedActions: urlRiskDominates
            ? [...result.recommendedActions, 'Do not open visible links until you verify their destination independently.']
            : result.recommendedActions,
          source: 'image',
          extractedPreview: extractedText.slice(0, 100),
          createdAt,
        };

        if (settings.HISTORY_ENABLED) {
          saveCheck(database, {
            id,
            type: 'message',
            contentPreview: extractedText.slice(0, 100),
            result: check,
            createdAt,
          });
        }
        response.status(201).json(check);
      } catch (error) {
        next(error);
      }
    },
  );

  app.get('/api/history', (request, response) => {
    const query = historyQuerySchema.safeParse(request.query);
    if (!query.success) {
      response.status(400).json({ error: 'limit must be an integer between 1 and 100.' });
      return;
    }
    response.json({
      historyEnabled: settings.HISTORY_ENABLED,
      checks: settings.HISTORY_ENABLED ? getRecentChecks(database, query.data.limit) : [],
    });
  });

  app.delete('/api/history', (_request, response, next) => {
    try {
      response.json({ deleted: deleteAllChecks(database) });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/checks/:id', (request, response) => {
    if (!settings.HISTORY_ENABLED) {
      response.status(404).json({ error: 'Check history is disabled.' });
      return;
    }
    const check = getCheck(database, request.params.id);
    if (!check) {
      response.status(404).json({ error: 'Check not found.' });
      return;
    }
    response.json(check);
  });

  app.get('/api/checks/:id/share', (request, response) => {
    if (!settings.HISTORY_ENABLED) {
      response.status(404).json({ error: 'Check history is disabled.' });
      return;
    }

    const check = getCheck(database, request.params.id);
    if (!check) {
      response.status(404).json({ error: 'Check not found.' });
      return;
    }

    const { type, score, verdict, scamType, flags, createdAt } = check.result;
    const summary = [
      `ScamShield ${type === 'url' ? 'link' : 'message'} check`,
      `Score: ${score}/100`,
      `Verdict: ${verdict}`,
      `Scam type: ${scamType && scamType !== 'none' ? scamType.replaceAll('_', ' ') : 'Not identified'}`,
      'Top red flags:',
      ...(flags ?? []).slice(0, 3).map(({ detail }) => `- ${detail}`),
      `Timestamp: ${createdAt}`,
      `Disclaimer: ${SHARE_DISCLAIMER}`,
    ].join('\n');

    response.type('text/plain').send(summary);
  });

  app.use((error, _request, response, _next) => {
    if (error instanceof ImageRequestError) {
      response.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        response.status(413).json({ error: 'The image must be 5 MB or smaller.' });
        return;
      }
      response.status(400).json({ error: 'The image upload could not be processed.' });
      return;
    }
    if (error?.type === 'entity.parse.failed') {
      response.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (error?.type === 'entity.too.large') {
      response.status(413).json({ error: 'Request body is too large.' });
      return;
    }

    console.error('Request failed.');
    response.status(500).json({ error: 'An internal server error occurred.' });
  });

  return app;
}
