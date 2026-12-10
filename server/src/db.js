import Database from 'better-sqlite3';

const STORED_FLAG_DETAILS = {
  URGENCY: 'Urgency language detected.',
  FINANCIAL_REQUEST: 'A financial request was detected.',
  SENSITIVE_INFORMATION_REQUEST: 'A request for sensitive information was detected.',
  PRIZE_CLAIM: 'A prize or lottery claim was detected.',
  IMPERSONATION: 'A possible impersonation was detected.',
  URGENT_LINK: 'An urgent message includes a link.',
  EXCESSIVE_CAPITALIZATION: 'Excessive capitalization was detected.',
  URGENT_SYMBOLS: 'Excessive urgency symbols were detected.',
  AI_RED_FLAG: 'AI analysis identified a potential warning sign.',
  IP_HOST: 'The URL uses an IP address as its host.',
  PUNYCODE_HOST: 'The URL host contains a punycode label.',
  BRAND_LOOKALIKE: 'The URL host resembles a known brand.',
  SUSPICIOUS_TLD: 'The URL uses a suspicious top-level domain.',
  EXCESSIVE_SUBDOMAINS: 'The URL host contains excessive subdomains.',
  AT_SYMBOL: 'The URL contains an at symbol.',
  URL_SHORTENER: 'The URL uses a link-shortening service.',
  LOGIN_KEYWORDS: 'The URL path or query contains login-related keywords.',
  LONG_URL: 'The URL is unusually long.',
  NON_STANDARD_PORT: 'The URL uses a non-standard port.',
  INSECURE_LOGIN: 'The URL requests login-related information over HTTP.',
};
const ALLOWED_SCAM_TYPES = new Set([
  'phishing',
  'advance_fee',
  'impersonation',
  'investment',
  'romance',
  'prize',
  'none',
]);

export function initializeDatabase(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS checks (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('url', 'message')),
      content_preview TEXT NOT NULL,
      score INTEGER NOT NULL,
      verdict TEXT NOT NULL,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS checks_created_at_idx ON checks (created_at DESC);
  `);
  return database;
}

export function createDatabase(filename = process.env.DATABASE_PATH ?? './scamshield.sqlite') {
  return initializeDatabase(new Database(filename));
}

export function saveCheck(database, { id, type, contentPreview, result, createdAt }) {
  const safeResult = {
    id,
    type,
    score: result.score,
    verdict: result.verdict,
    flags: result.flags.map(({ code, severity }) => ({
      code,
      severity,
      detail: STORED_FLAG_DETAILS[code] ?? 'A potential warning sign was detected.',
    })),
    scamType: ALLOWED_SCAM_TYPES.has(result.scamType) ? result.scamType : null,
    explanation: 'This saved summary does not retain the original message or link.',
    recommendedActions: ['Review the original message or link if you still have it.'],
    createdAt,
  };

  database.prepare(`
    INSERT INTO checks (id, type, content_preview, score, verdict, result_json, created_at)
    VALUES (@id, @type, @contentPreview, @score, @verdict, @resultJson, @createdAt)
  `).run({
    id,
    type,
    contentPreview: contentPreview.slice(0, 100),
    score: result.score,
    verdict: result.verdict,
    resultJson: JSON.stringify(safeResult),
    createdAt,
  });
}

export function deleteAllChecks(database) {
  return database.prepare('DELETE FROM checks').run().changes;
}

export function getCheck(database, id) {
  const row = database.prepare(`
    SELECT id, type, content_preview AS contentPreview, score, verdict, result_json AS resultJson, created_at AS createdAt
    FROM checks
    WHERE id = ?
  `).get(id);

  if (!row) return null;
  const { resultJson, ...check } = row;
  return { ...check, result: JSON.parse(resultJson) };
}

export function getRecentChecks(database, limit) {
  return database.prepare(`
    SELECT id, type, content_preview AS contentPreview, score, verdict, result_json AS resultJson, created_at AS createdAt
    FROM checks
    ORDER BY created_at DESC, rowid DESC
    LIMIT ?
  `).all(limit).map(({ resultJson, ...row }) => ({
    ...row,
    result: JSON.parse(resultJson),
  }));
}
