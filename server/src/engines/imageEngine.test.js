import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { closeLocalImageAnalyzer, createImageAnalyzer } from './imageEngine.js';

const extraction = {
  extracted_text: 'Your account needs verification.',
  visible_links: ['https://verify.example.test'],
  has_sender_info: true,
};

describe('createImageAnalyzer', () => {
  it('uses Gemini when Anthropic is not configured and parses its JSON response', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{ text: JSON.stringify(extraction) }],
          },
        }],
      }),
    }));
    const analyzer = createImageAnalyzer({
      apiKey: '',
      geminiApiKey: 'gemini-test-key',
      geminiModel: 'gemini-test-model',
      fetchImpl,
    });

    await expect(analyzer(Buffer.from('test-image'), 'image/png')).resolves.toEqual(extraction);

    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test-model:generateContent');
    expect(url).not.toContain('gemini-test-key');
    expect(options.headers['x-goog-api-key']).toBe('gemini-test-key');
    expect(options.body).toContain('"mimeType":"image/png"');
    expect(options.body).toContain('"responseMimeType":"application/json"');
  });

  it('uses the injected local OCR when neither cloud provider is configured', async () => {
    const localAnalyzer = vi.fn(async () => extraction);
    const image = Buffer.from('local-image');
    const analyzer = createImageAnalyzer({
      apiKey: '',
      geminiApiKey: '',
      localAnalyzer,
    });

    await expect(analyzer(image, 'image/png', 'hi')).resolves.toEqual(extraction);
    expect(localAnalyzer).toHaveBeenCalledWith(image, 'hi');
  });

  it('extracts readable text locally without an API key', async () => {
    const svg = Buffer.from(
      '<svg width="800" height="180" xmlns="http://www.w3.org/2000/svg">'
      + '<rect width="100%" height="100%" fill="white"/>'
      + '<text x="35" y="115" font-family="Arial" font-size="52" font-weight="bold">'
      + 'VERIFY ACCOUNT NOW</text></svg>',
    );
    const image = await sharp(svg).png().toBuffer();
    const analyzer = createImageAnalyzer({ apiKey: '', geminiApiKey: '' });

    try {
      const result = await analyzer(image, 'image/png', 'en');
      expect(result.extracted_text.toUpperCase()).toContain('VERIFY');
    } finally {
      await closeLocalImageAnalyzer();
    }
  }, 30_000);

  it('returns a generic provider error when Gemini rejects an image request', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 403 }));
    const analyzer = createImageAnalyzer({
      apiKey: '',
      geminiApiKey: 'gemini-test-key',
      fetchImpl,
    });

    await expect(analyzer(Buffer.from('test-image'), 'image/png'))
      .rejects.toMatchObject({
        name: 'ImageRequestError',
        status: 502,
        message: 'We could not analyze this image right now. Please try again.',
      });
  });

  it('rejects a Gemini response that does not match the extraction schema', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"extracted_text":"missing fields"}' }] } }],
      }),
    }));
    const analyzer = createImageAnalyzer({
      apiKey: '',
      geminiApiKey: 'gemini-test-key',
      fetchImpl,
    });

    await expect(analyzer(Buffer.from('test-image'), 'image/png'))
      .rejects.toMatchObject({
        name: 'ImageRequestError',
        status: 502,
        message: 'We could not read the analysis response. Please try again.',
      });
  });

  it('parses a Gemini JSON response wrapped in a markdown fence', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{ text: `\`\`\`json\n${JSON.stringify(extraction)}\n\`\`\`` }],
          },
        }],
      }),
    }));
    const analyzer = createImageAnalyzer({
      apiKey: '',
      geminiApiKey: 'gemini-test-key',
      geminiModel: 'gemini-test-model',
      fetchImpl,
    });

    await expect(analyzer(Buffer.from('test-image'), 'image/png')).resolves.toEqual(extraction);
  });
});
