const API_ORIGIN_KEY = 'scamshield-api-origin';
const DEFAULT_API_ORIGIN = 'http://localhost:3001';
const form = document.querySelector('#check-form');
const originInput = document.querySelector('#api-origin');
const checkButton = document.querySelector('#check-button');
const disconnectButton = document.querySelector('#disconnect-button');
const pageUrlElement = document.querySelector('#page-url');
const errorElement = document.querySelector('#error');
const statusElement = document.querySelector('#status');
const resultElement = document.querySelector('#result');
const scoreElement = document.querySelector('#score');
const verdictElement = document.querySelector('#verdict');
const flagsElement = document.querySelector('#flags');

const contextUrl = new URLSearchParams(window.location.search).get('url');
let activeTabUrl = null;
if (contextUrl) {
  chrome.runtime.sendMessage({ type: 'RESET_ACTION_POPUP' });
  document.querySelector('#page-title').textContent = 'Check this link';
  document.querySelector('#button-label').textContent = 'Check this link';
  checkButton.disabled = false;
}

originInput.value = localStorage.getItem(API_ORIGIN_KEY) ?? DEFAULT_API_ORIGIN;

function normalizeApiOrigin(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Enter a valid API origin, such as https://api.example.com.');
  }

  if (!['http:', 'https:'].includes(url.protocol)
    || url.username
    || url.password
    || (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    || (url.pathname !== '/' && url.pathname !== '')
    || url.search
    || url.hash) {
    throw new Error('Use an HTTPS API origin (HTTP is allowed only for localhost), without a path.');
  }

  return url.origin;
}

function hostPermissionPattern(origin) {
  const url = new URL(origin);
  return `${url.protocol}//${url.host}/*`;
}

async function updateDisconnectButton() {
  const savedOrigin = localStorage.getItem(API_ORIGIN_KEY);
  if (!savedOrigin) {
    disconnectButton.hidden = true;
    return;
  }
  const origin = normalizeApiOrigin(savedOrigin);
  disconnectButton.hidden = !(await chrome.permissions.contains({
    origins: [hostPermissionPattern(origin)],
  }));
}

function showError(message) {
  errorElement.textContent = message;
  errorElement.hidden = false;
}

updateDisconnectButton().catch((error) => showError(error.message));

disconnectButton.addEventListener('click', async () => {
  errorElement.hidden = true;
  disconnectButton.disabled = true;
  try {
    const savedOrigin = localStorage.getItem(API_ORIGIN_KEY);
    if (!savedOrigin) throw new Error('No ScamShield server is connected.');
    const origin = normalizeApiOrigin(savedOrigin);
    const removed = await chrome.permissions.remove({
      origins: [hostPermissionPattern(origin)],
    });
    if (!removed) throw new Error('Server access could not be revoked. Try again in Chrome settings.');

    localStorage.removeItem(API_ORIGIN_KEY);
    originInput.value = DEFAULT_API_ORIGIN;
    disconnectButton.hidden = true;
    resultElement.hidden = true;
    statusElement.hidden = true;
  } catch (error) {
    showError(error.message || 'The server connection could not be removed.');
  } finally {
    disconnectButton.disabled = false;
  }
});

function severityRank(severity) {
  return { high: 0, medium: 1, low: 2 }[severity] ?? 3;
}

function renderResult(result) {
  const tone = result.score >= 70 ? 'high' : result.score >= 30 ? 'medium' : 'low';
  scoreElement.className = `score score--${tone}`;
  scoreElement.textContent = String(result.score);
  scoreElement.setAttribute('aria-label', `Risk score ${result.score} out of 100`);
  verdictElement.textContent = {
    likely_scam: 'Likely scam',
    suspicious: 'Needs a closer look',
    safe: 'No strong warning signs',
  }[result.verdict] ?? result.verdict;

  const topFlags = [...(result.flags ?? [])]
    .sort((left, right) => severityRank(left.severity) - severityRank(right.severity))
    .slice(0, 3);

  flagsElement.replaceChildren();
  if (topFlags.length === 0) {
    const item = document.createElement('li');
    item.className = 'no-flags';
    item.textContent = 'No common warning signs were detected.';
    flagsElement.append(item);
  } else {
    for (const flag of topFlags) {
      const item = document.createElement('li');
      item.className = 'flag';
      const badge = document.createElement('span');
      badge.className = `severity severity--${flag.severity ?? 'medium'}`;
      badge.textContent = flag.severity ?? 'note';
      const detail = document.createElement('span');
      detail.textContent = flag.detail ?? flag.code ?? 'Potential warning sign detected.';
      item.append(badge, detail);
      flagsElement.append(item);
    }
  }

  resultElement.hidden = false;
}

async function checkUrl(value) {
  errorElement.hidden = true;
  resultElement.hidden = true;
  statusElement.hidden = false;
  statusElement.textContent = 'Checking the URL…';
  checkButton.disabled = true;

  try {
    let submittedUrl;
    try {
      submittedUrl = new URL(value);
    } catch {
      throw new Error('The selected link is not a valid URL.');
    }
    if (!['http:', 'https:'].includes(submittedUrl.protocol)) {
      throw new Error('Only HTTP and HTTPS links can be checked.');
    }

    const origin = normalizeApiOrigin(originInput.value);
    originInput.value = origin;

    const hostPattern = hostPermissionPattern(origin);
    const granted = await chrome.permissions.request({ origins: [hostPattern] });
    if (!granted) {
      throw new Error('Permission for this API origin was not granted. No URL was sent.');
    }
    const previousOrigin = localStorage.getItem(API_ORIGIN_KEY);
    if (previousOrigin) {
      const previous = normalizeApiOrigin(previousOrigin);
      if (previous !== origin) {
        const previousPattern = hostPermissionPattern(previous);
        const previousGranted = await chrome.permissions.contains({ origins: [previousPattern] });
        if (previousGranted) {
          const previousRemoved = await chrome.permissions.remove({ origins: [previousPattern] });
          if (!previousRemoved) {
            await chrome.permissions.remove({ origins: [hostPattern] });
            throw new Error('Previous server access could not be revoked. No URL was sent; remove it in Chrome settings and try again.');
          }
        }
      }
    }
    localStorage.setItem(API_ORIGIN_KEY, origin);
    disconnectButton.hidden = false;

    let response;
    try {
      response = await fetch(`${origin}/api/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'url', content: value }),
      });
    } catch {
      throw new Error('Could not reach the ScamShield API. Check the API origin and your connection.');
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error('The ScamShield API returned an unreadable response.');
    }
    if (!response.ok) {
      throw new Error(data.error || `The ScamShield API returned status ${response.status}.`);
    }

    statusElement.hidden = true;
    renderResult(data);
  } catch (error) {
    statusElement.hidden = true;
    showError(error.message || 'The URL could not be checked.');
  } finally {
    checkButton.disabled = false;
  }
}

async function getActiveTabUrl() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) {
    throw new Error('The current tab URL is unavailable. Open a web page and try again.');
  }
  let url;
  try {
    url = new URL(tab.url);
  } catch {
    throw new Error('This page does not have a checkable web URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Only HTTP and HTTPS page URLs can be checked.');
  }
  return tab.url;
}

if (contextUrl) {
  pageUrlElement.textContent = contextUrl;
} else {
  getActiveTabUrl()
    .then((url) => {
      activeTabUrl = url;
      pageUrlElement.textContent = url;
      checkButton.disabled = false;
    })
    .catch((error) => {
      pageUrlElement.textContent = error.message;
      showError(error.message);
    });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const url = contextUrl ?? activeTabUrl;
  if (!url) {
    showError('The active tab URL is unavailable. Open a web page and try again.');
    return;
  }
  await checkUrl(url);
});
