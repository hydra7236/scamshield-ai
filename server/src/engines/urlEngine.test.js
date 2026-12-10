import { describe, expect, it, vi } from 'vitest';
import { analyzeUrl } from './urlEngine.js';

describe('analyzeUrl', () => {
  it('scores a clean HTTPS URL low', () => {
    const result = analyzeUrl('https://www.wikipedia.org');

    expect(result.score).toBe(0);
    expect(result.flags).toEqual([]);
    expect(result.parsed.hostname).toBe('www.wikipedia.org');
  });

  it('analyzes URLs without making network requests', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    try {
      analyzeUrl('https://example.xyz/login');
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('returns an error flag for malformed URLs', () => {
    const result = analyzeUrl('not a URL');

    expect(result.score).toBe(0);
    expect(result.flags[0].code).toBe('INVALID_URL');
  });

  it('rejects non-HTTP protocols', () => {
    expect(analyzeUrl('ftp://example.com').flags[0].code).toBe('INVALID_URL');
  });

  it('flags an IP address hostname', () => {
    expect(analyzeUrl('http://192.168.1.5/login').flags.map(({ code }) => code))
      .toContain('IP_HOST');
  });

  it('flags punycode hostnames', () => {
    expect(analyzeUrl('https://xn--pple-43d.com').flags.map(({ code }) => code))
      .toContain('PUNYCODE_HOST');
  });

  it('flags a brand name on an unofficial domain', () => {
    expect(analyzeUrl('https://paypal-login.example.com').flags.map(({ code }) => code))
      .toContain('BRAND_LOOKALIKE');
  });

  it('does not flag an official brand domain or its subdomain', () => {
    expect(analyzeUrl('https://login.paypal.com').flags.map(({ code }) => code))
      .not.toContain('BRAND_LOOKALIKE');
  });

  it('flags a suspicious TLD', () => {
    expect(analyzeUrl('https://example.xyz').flags.map(({ code }) => code))
      .toContain('SUSPICIOUS_TLD');
  });

  it('flags hosts with four or more dots', () => {
    expect(analyzeUrl('https://a.b.c.d.example.com').flags.map(({ code }) => code))
      .toContain('EXCESSIVE_SUBDOMAINS');
  });

  it('flags an at symbol in the URL', () => {
    expect(analyzeUrl('https://trusted.example@evil.example').flags.map(({ code }) => code))
      .toContain('AT_SYMBOL');
  });

  it('flags known URL shorteners', () => {
    expect(analyzeUrl('https://bit.ly/abc123').flags.map(({ code }) => code))
      .toContain('URL_SHORTENER');
  });

  it('flags login keywords in the query and insecure HTTP', () => {
    const result = analyzeUrl('http://example.com/?next=login');

    expect(result.flags.map(({ code }) => code))
      .toEqual(expect.arrayContaining(['LOGIN_KEYWORDS', 'INSECURE_LOGIN']));
  });

  it('flags long URLs and non-standard ports', () => {
    const result = analyzeUrl(`https://example.com:8443/${'a'.repeat(205)}`);

    expect(result.flags.map(({ code }) => code))
      .toEqual(expect.arrayContaining(['LONG_URL', 'NON_STANDARD_PORT']));
  });

  it('caps the total score at 100', () => {
    const result = analyzeUrl(
      `http://paypal-login.xyz:8080/a.b.c.d.example.com/${'login'.repeat(50)}@evil`,
    );

    expect(result.score).toBe(100);
  });
});
