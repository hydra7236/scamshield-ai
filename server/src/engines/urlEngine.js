import { isIP } from 'node:net';

const SUSPICIOUS_TLDS = new Set([
  'zip',
  'xyz',
  'top',
  'click',
  'tk',
  'gq',
  'ml',
  'cf',
  'work',
  'support',
]);

const URL_SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'is.gd',
  'cutt.ly',
]);

const LOGIN_KEYWORDS = [
  'login',
  'verify',
  'secure',
  'account',
  'update',
  'confirm',
  'wallet',
  'signin',
];

const BRAND_DOMAINS = {
  paypal: ['paypal.com'],
  amazon: ['amazon.com', 'amazon.co.uk', 'amazon.in'],
  apple: ['apple.com'],
  google: ['google.com'],
  microsoft: ['microsoft.com'],
  netflix: ['netflix.com'],
  sbi: ['sbi.co.in', 'onlinesbi.sbi'],
  hdfc: ['hdfcbank.com'],
  icici: ['icicibank.com'],
  paytm: ['paytm.com'],
  irs: ['irs.gov'],
  bankofamerica: ['bankofamerica.com'],
  chase: ['chase.com'],
  wellsfargo: ['wellsfargo.com'],
  citi: ['citi.com', 'citibank.com'],
  hsbc: ['hsbc.com'],
  barclays: ['barclays.co.uk', 'barclays.com'],
  santander: ['santander.com'],
  axisbank: ['axisbank.com'],
  kotak: ['kotak.com', 'kotakbank.com'],
  pnb: ['pnbindia.in'],
  canarabank: ['canarabank.com'],
  unionbank: ['unionbankofindia.co.in'],
  bankofbaroda: ['bankofbaroda.in'],
};

function hasBrandLookalike(hostname) {
  return Object.entries(BRAND_DOMAINS).some(([brand, officialDomains]) => {
    if (!hostname.includes(brand)) return false;

    return !officialDomains.some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    );
  });
}

function hasLoginKeywords(pathAndQuery) {
  const decodedQuery = new URLSearchParams(pathAndQuery.split('?')[1] ?? '')
    .toString()
    .toLowerCase();

  return LOGIN_KEYWORDS.some(
    (keyword) => pathAndQuery.includes(keyword) || decodedQuery.includes(keyword),
  );
}

export function analyzeUrl(rawUrl) {
  let url;

  try {
    if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
      throw new TypeError('URL must be a non-empty string.');
    }
    url = new URL(rawUrl);
  } catch {
    return {
      score: 0,
      flags: [
        {
          code: 'INVALID_URL',
          severity: 'high',
          detail: 'The input is not a valid absolute HTTP or HTTPS URL.',
        },
      ],
      parsed: {},
    };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      score: 0,
      flags: [
        {
          code: 'INVALID_URL',
          severity: 'high',
          detail: 'Only absolute HTTP and HTTPS URLs can be analyzed.',
        },
      ],
      parsed: {},
    };
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  const parsed = {
    protocol: url.protocol,
    hostname,
    port: url.port,
    pathname: url.pathname,
    query: url.search,
    hash: url.hash,
  };
  const flags = [];
  let score = 0;

  function addFlag(code, severity, points, detail) {
    flags.push({ code, severity, detail });
    score += points;
  }

  const normalizedIp = hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
  if (isIP(normalizedIp)) {
    addFlag('IP_HOST', 'high', 35, 'The hostname is an IP address rather than a domain name.');
  }

  if (hostname.includes('xn--')) {
    addFlag(
      'PUNYCODE_HOST',
      'high',
      30,
      'The hostname contains a punycode label that may disguise a lookalike domain.',
    );
  }

  if (hasBrandLookalike(hostname)) {
    addFlag(
      'BRAND_LOOKALIKE',
      'high',
      30,
      'The hostname contains a known brand name but is not on its official-domain allow-list.',
    );
  }

  const tld = hostname.split('.').pop();
  if (SUSPICIOUS_TLDS.has(tld)) {
    addFlag('SUSPICIOUS_TLD', 'medium', 15, `The .${tld} top-level domain is commonly abused.`);
  }

  if ((hostname.match(/\./g) ?? []).length >= 4) {
    addFlag(
      'EXCESSIVE_SUBDOMAINS',
      'medium',
      10,
      'The hostname contains four or more dots, indicating many subdomains.',
    );
  }

  if (rawUrl.includes('@')) {
    addFlag('AT_SYMBOL', 'high', 25, 'The URL contains an @ symbol that can obscure its destination.');
  }

  if (URL_SHORTENERS.has(hostname)) {
    addFlag('URL_SHORTENER', 'medium', 10, 'The hostname is a known URL-shortening service.');
  }

  const pathAndQuery = `${url.pathname}${url.search}`.toLowerCase();
  const asksForLogin = hasLoginKeywords(pathAndQuery);
  if (asksForLogin) {
    addFlag(
      'LOGIN_KEYWORDS',
      'medium',
      15,
      'The path or query contains login or account-verification language.',
    );
  }

  if (rawUrl.length > 200) {
    addFlag('LONG_URL', 'low', 5, 'The URL is longer than 200 characters.');
  }

  if (url.port) {
    addFlag('NON_STANDARD_PORT', 'medium', 10, `The URL uses non-standard port ${url.port}.`);
  }

  if (url.protocol === 'http:' && asksForLogin) {
    addFlag(
      'INSECURE_LOGIN',
      'medium',
      10,
      'The URL requests login-related information without HTTPS.',
    );
  }

  return { score: Math.min(score, 100), flags, parsed };
}
