import { useEffect, useRef, useState } from 'react';
import { animate, motion, useInView, useReducedMotion } from 'framer-motion';
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useNavigate,
  useParams,
} from 'react-router-dom';
import en from './i18n/en.json';
import hi from './i18n/hi.json';
import kn from './i18n/kn.json';

const translations = { en, hi, kn };
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

function apiPath(path) {
  return `${API_BASE_URL}${path}`;
}

async function fetchJson(path, options, t) {
  let response;
  try {
    response = await fetch(apiPath(path), options);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error(t?.('errors.connection') ?? en.errors.connection);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(t?.('errors.unreadable') ?? en.errors.unreadable);
  }

  if (!response.ok) {
    throw new Error(data.error
      ?? t?.('errors.requestFailed', '', { status: response.status })
      ?? `Request failed (${response.status}). Please try again.`);
  }
  return data;
}

function scoreTone(score) {
  if (score >= 70) return 'high';
  if (score >= 30) return 'medium';
  return 'low';
}

function Reveal({ children }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: 0.12 });
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.div
      ref={ref}
      initial={shouldReduceMotion ? false : 'hidden'}
      animate={shouldReduceMotion || inView ? 'visible' : 'hidden'}
      variants={{
        hidden: { opacity: 0, y: 24, filter: 'blur(6px)' },
        visible: {
          opacity: 1,
          y: 0,
          filter: 'blur(0px)',
          transition: { duration: shouldReduceMotion ? 0 : 0.55, ease: [0.22, 1, 0.36, 1] },
        },
      }}
    >
      {children}
    </motion.div>
  );
}

function PrimaryButton({ children, ...props }) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.button
      {...props}
      whileHover={shouldReduceMotion ? undefined : { y: -2, scale: 1.02 }}
      whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 400, damping: 22 }}
    >
      {children}
    </motion.button>
  );
}

function verdictLabel(verdict, t) {
  return t(`result.verdict.${verdict}`, verdict);
}

function formatLabel(value, t) {
  if (!value || value === 'none') return t('result.notIdentified');
  const fallback = value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  return t(`result.scamTypes.${value}`, fallback);
}

async function fetchText(path, t) {
  let response;
  try {
    response = await fetch(apiPath(path));
  } catch {
    throw new Error(t('errors.connection'));
  }

  const text = await response.text();
  if (!response.ok) {
    throw new Error(t('errors.requestFailed', '', { status: response.status }));
  }
  return text;
}

async function copyText(text) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable.');
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.setAttribute('aria-hidden', 'true');
    textarea.tabIndex = -1;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    if (!copied) throw new Error('Clipboard access failed.');
  }
}

function Layout() {
  const [language, setLanguage] = useState('en');
  const [reportScamUrl, setReportScamUrl] = useState(null);
  const [serverStatus, setServerStatus] = useState('checking');
  const [healthCheckAttempt, setHealthCheckAttempt] = useState(0);
  const [isLoggedIn, setIsLoggedIn] = useState(
    () => sessionStorage.getItem('scamshield-demo-login') === 'true',
  );
  const t = (key, fallback = '', values = {}) => {
    const read = (dictionary) => key.split('.').reduce((value, part) => value?.[part], dictionary);
    const value = read(translations[language]) ?? read(en) ?? fallback ?? key;
    return String(value).replace(/\{(\w+)\}/g, (_match, name) => values[name] ?? '');
  };

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    let active = true;
    let checking = false;
    let controller;

    async function checkServer() {
      if (checking) return;
      if (!navigator.onLine) {
        setServerStatus('disconnected');
        return;
      }

      checking = true;
      controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(apiPath('/api/health'), { signal: controller.signal });
        if (!response.ok) throw new Error('Health check failed.');
        const data = await response.json();
        if (active) setServerStatus(data.status === 'ok' ? 'connected' : 'disconnected');
      } catch {
        if (active) setServerStatus('disconnected');
      } finally {
        window.clearTimeout(timeoutId);
        checking = false;
        controller = null;
      }
    }

    const handleOnline = () => checkServer();
    const handleOffline = () => {
      controller?.abort();
      setServerStatus('disconnected');
    };

    checkServer();
    const intervalId = window.setInterval(checkServer, 30_000);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [healthCheckAttempt]);

  useEffect(() => {
    let active = true;
    fetchJson('/api/config', undefined, t)
      .then((data) => {
        if (active) setReportScamUrl(data.reportScamUrl);
      })
      .catch(() => {
        if (active) setReportScamUrl(null);
      });
    return () => { active = false; };
  }, [language]);

  return (
    <div className="app-shell" lang={language}>
      <header className="topbar">
        <Link className="brand" to="/" aria-label="ScamShield home">
          <span className="brand-mark" aria-hidden="true">S</span>
          <span>ScamShield</span>
        </Link>
        <nav className="main-nav" aria-label={t('header.mainNavigation', 'Main navigation')}>
          {isLoggedIn ? (
            <>
              <NavLink end to="/">{t('header.newCheck')}</NavLink>
              <NavLink to="/history">{t('header.history')}</NavLink>
              <button
                className="nav-button"
                type="button"
                onClick={() => {
                  sessionStorage.removeItem('scamshield-demo-login');
                  setIsLoggedIn(false);
                }}
              >
                {t('header.logout')}
              </button>
            </>
            ) : (
            <NavLink to="/login">{t('header.login', 'Login')}</NavLink>
            )}
          {reportScamUrl && (
            <a className="report-link" href={reportScamUrl} target="_blank" rel="noreferrer">
              {t('header.reportScam')} <span aria-hidden="true">↗</span>
            </a>
          )}
        </nav>
        <div className={`server-status server-status--${serverStatus}`} role="status" aria-live="polite">
          <span className="server-status-dot" aria-hidden="true" />
          <span>{t(`header.server.${serverStatus}`)}</span>
          {serverStatus !== 'connected' && (
            <button
              className="server-reconnect-button"
              type="button"
              disabled={serverStatus === 'checking'}
              onClick={() => {
                setServerStatus('checking');
                setHealthCheckAttempt((attempt) => attempt + 1);
              }}
            >
              {t('header.server.reconnect')}
            </button>
          )}
        </div>
        <label className="language-control">
          <span className="sr-only">{t('header.language')}</span>
          <select aria-label={t('header.language')} value={language} onChange={(event) => setLanguage(event.target.value)}>
            <option value="en">{t('header.english')}</option>
            <option value="hi">{t('header.hindi')}</option>
            <option value="kn">{t('header.kannada')}</option>
          </select>
        </label>
      </header>
      <main className="main-content">
        <Routes>
          <Route
            path="/"
            element={isLoggedIn
              ? <CheckPage language={language} t={t} />
              : <Navigate to="/login" replace />}
          />
          <Route
            path="/login"
            element={isLoggedIn
              ? <Navigate to="/" replace />
              : <LoginPage t={t} onLogin={() => setIsLoggedIn(true)} />}
          />
          <Route
            path="/history"
            element={isLoggedIn
              ? <HistoryPage language={language} t={t} />
              : <Navigate to="/login" replace />}
          />
          <Route
            path="/history/:id"
            element={isLoggedIn
              ? <HistoryDetailPage language={language} t={t} />
              : <Navigate to="/login" replace />}
          />
          <Route path="*" element={<NotFoundPage t={t} />} />
        </Routes>
      </main>
      <footer className="site-footer">
        <span className="footer-shield" aria-hidden="true">✓</span>
        <span>{t('footer.tagline')}</span>
      </footer>
    </div>
  );
}

function LoginPage({ t, onLogin }) {
  const navigate = useNavigate();

  useEffect(() => {
    document.title = `${t('login.title')} | ScamShield`;
    return () => { document.title = 'ScamShield AI'; };
  }, [t]);

  function handleSubmit(event) {
    event.preventDefault();
    sessionStorage.setItem('scamshield-demo-login', 'true');
    onLogin();
    navigate('/', { replace: true });
  }

  return (
    <section className="login-page" aria-labelledby="login-title">
      <div className="login-heading">
        <p className="eyebrow">{t('login.eyebrow')}</p>
        <h1 id="login-title">{t('login.title')}</h1>
        <p>{t('login.description')}</p>
      </div>
      <form className="login-form card" onSubmit={handleSubmit}>
        <label className="input-label" htmlFor="login-email">{t('login.email')}</label>
        <input
          className="login-input"
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          required
        />
        <label className="input-label" htmlFor="login-password">{t('login.password')}</label>
        <input
          className="login-input"
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <PrimaryButton className="primary-button" type="submit">{t('login.submit')}</PrimaryButton>
        <p className="login-demo-note">{t('login.demoNote')}</p>
        <Link className="login-home-link" to="/">{t('login.backToApp')}</Link>
      </form>
    </section>
  );
}

function CheckPage({ language, t }) {
  const [type, setType] = useState('url');
  const [content, setContent] = useState('');
  const [activity, setActivity] = useState({ checks: [], status: 'loading' });
  const [imageFile, setImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState('');
  const [draggingImage, setDraggingImage] = useState(false);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const imageInputRef = useRef(null);
  const requestControllerRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetchJson('/api/history?limit=100', undefined, t)
      .then((data) => {
        if (active) {
          setActivity({
            checks: data.checks,
            status: data.historyEnabled === false ? 'disabled' : 'ready',
          });
        }
      })
      .catch(() => {
        if (active) setActivity({ checks: [], status: 'unavailable' });
      });
    return () => { active = false; };
  }, [language]);

  useEffect(() => () => requestControllerRef.current?.abort(), []);
  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl('');
      return undefined;
    }
    const previewUrl = URL.createObjectURL(imageFile);
    setImagePreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [imageFile]);

  function selectImage(file) {
    setError('');
    setResult(null);
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setImageFile(null);
      setError(t('check.imageTypeError'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImageFile(null);
      setError(t('check.imageSizeError'));
      return;
    }
    setImageFile(file);
  }

  function removeImage() {
    setImageFile(null);
    setError('');
    setResult(null);
    if (imageInputRef.current) imageInputRef.current.value = '';
  }

  function changeType(nextType) {
    setType(nextType);
    setError('');
    setResult(null);
  }

  function startQuickCheck(nextType) {
    changeType(nextType);
    document.getElementById('checker')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setResult(null);
    setLoading(true);
    const controller = new AbortController();
    requestControllerRef.current = controller;
    try {
      const isImage = type === 'image';
      const formData = new FormData();
      if (isImage) {
        formData.append('image', imageFile);
        formData.append('uiLanguage', language);
      }
      const data = await fetchJson(isImage ? '/api/check/image' : '/api/check', {
        method: 'POST',
        ...(isImage
          ? { body: formData }
          : {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type, content, uiLanguage: language }),
          }),
        signal: controller.signal,
      }, t);
      setResult(data);
      setActivity((current) => current.status === 'ready'
        ? {
          ...current,
          checks: [data, ...current.checks.filter((check) => check.id !== data.id)].slice(0, 100),
        }
        : current);
    } catch (requestError) {
      if (requestError.name !== 'AbortError') setError(requestError.message);
    } finally {
      if (requestControllerRef.current === controller) {
        requestControllerRef.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <section className="check-page" aria-labelledby="check-title">
      <Reveal>
        <section className="dashboard-hero">
          <div className="dashboard-hero-copy">
            <p className="dashboard-kicker"><span className="eyebrow-dot" />{t('dashboard.heroBadge')}</p>
            <h1 id="check-title">{t('check.title')}</h1>
            <p className="dashboard-hero-description">{t('check.intro')}</p>
            <div className="dashboard-hero-actions">
              <a className="dashboard-primary" href="#checker">
                {t('dashboard.startCheck')} <span aria-hidden="true">↘</span>
              </a>
              <Link className="dashboard-secondary" to="/history">
                {t('dashboard.viewHistory')} <span aria-hidden="true">↗</span>
              </Link>
            </div>
            <p className="dashboard-ready"><span aria-hidden="true" />{t('dashboard.workspaceReady')}</p>
          </div>
          <div className="security-scene" role="img" aria-label={t('dashboard.visualLabel')}>
            <div className="scene-glow" />
            <div className="scene-orbit scene-orbit--outer" />
            <div className="scene-orbit scene-orbit--inner" />
            <div className="scene-core">
              <svg className="scene-shield" viewBox="0 0 120 140" aria-hidden="true">
                <path d="M60 7 108 25v38c0 31-20 54-48 69C32 117 12 94 12 63V25L60 7Z" />
                <path d="m39 69 14 14 29-31" />
              </svg>
              <span>{t('dashboard.shieldLabel')}</span>
            </div>
            <div className="scene-float scene-float--link"><span aria-hidden="true">↗</span></div>
            <div className="scene-float scene-float--message"><span aria-hidden="true">✉</span></div>
            <div className="scene-float scene-float--image"><span aria-hidden="true">▧</span></div>
            <div className="scene-signal"><span />{t('dashboard.protectionActive')}</div>
          </div>
        </section>
      </Reveal>

      <section className="dashboard-overview" aria-labelledby="overview-title">
        <div className="overview-heading">
          <div>
            <p className="eyebrow">{t('dashboard.overviewEyebrow')}</p>
            <h2 id="overview-title">{t('dashboard.overviewTitle')}</h2>
          </div>
          <Link className="overview-link" to="/history">
            {t('dashboard.fullHistory')} <span aria-hidden="true">→</span>
          </Link>
        </div>
        <div className="activity-grid">
          <article className="activity-card card">
            <span className="activity-icon activity-icon--checks" aria-hidden="true">⌁</span>
            <span className="activity-label">{t('dashboard.recentChecks')}</span>
            <strong>{activity.status === 'ready' ? activity.checks.length : '—'}</strong>
            <span className="activity-help">{t(`dashboard.activity.${activity.status}`)}</span>
          </article>
          <article className="activity-card card">
            <span className="activity-icon activity-icon--flagged" aria-hidden="true">!</span>
            <span className="activity-label">{t('dashboard.flaggedChecks')}</span>
            <strong>{activity.status === 'ready'
              ? activity.checks.filter((check) => check.score >= 30).length
              : '—'}</strong>
            <span className="activity-help">{t('dashboard.flaggedHelp')}</span>
          </article>
          <article className="activity-card activity-card--highlight card">
            <span className="activity-icon activity-icon--safe" aria-hidden="true">✓</span>
            <span className="activity-label">{t('dashboard.lowerRiskChecks')}</span>
            <strong>{activity.status === 'ready'
              ? activity.checks.filter((check) => check.score < 30).length
              : '—'}</strong>
            <span className="activity-help">{t('dashboard.lowerRiskHelp')}</span>
          </article>
        </div>
      </section>

      <section className="quick-checks" aria-labelledby="quick-checks-title">
        <div className="quick-checks-heading">
          <div>
            <p className="eyebrow">{t('dashboard.quickEyebrow')}</p>
            <h2 id="quick-checks-title">{t('dashboard.quickTitle')}</h2>
          </div>
          <p>{t('dashboard.quickDescription')}</p>
        </div>
        <div className="quick-check-grid">
          {[
            { value: 'url', icon: '↗', title: t('check.link'), copy: t('dashboard.quickLink') },
            { value: 'message', icon: '✉', title: t('check.message'), copy: t('dashboard.quickMessage') },
            { value: 'image', icon: '▧', title: t('check.image'), copy: t('dashboard.quickImage') },
          ].map((item) => (
            <button
              className={`quick-check-card card ${type === item.value ? 'is-selected' : ''}`}
              type="button"
              key={item.value}
              aria-pressed={type === item.value}
              aria-controls="checker"
              onClick={() => startQuickCheck(item.value)}
            >
              <span className="quick-check-icon" aria-hidden="true">{item.icon}</span>
              <span className="quick-check-copy">
                <strong>{item.title}</strong>
                <span>{item.copy}</span>
              </span>
              <span className="quick-check-arrow" aria-hidden="true">↘</span>
            </button>
          ))}
        </div>
      </section>

      <Reveal>
        <form id="checker" className="check-form card dashboard-form" onSubmit={handleSubmit}>
          <fieldset className="type-fieldset">
          <legend>{t('check.prompt')}</legend>
          <div className="type-toggle">
            <label className={`type-option ${type === 'url' ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name="check-type"
                value="url"
                checked={type === 'url'}
                onChange={() => changeType('url')}
              />
              <span className="type-icon" aria-hidden="true">↗</span>
              <span>{t('check.link')}</span>
            </label>
            <label className={`type-option ${type === 'message' ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name="check-type"
                value="message"
                checked={type === 'message'}
                onChange={() => changeType('message')}
              />
              <span className="type-icon message-icon" aria-hidden="true">☰</span>
              <span>{t('check.message')}</span>
            </label>
            <label className={`type-option ${type === 'image' ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name="check-type"
                value="image"
                checked={type === 'image'}
                onChange={() => changeType('image')}
              />
              <span className="type-icon" aria-hidden="true">▧</span>
              <span>{t('check.image')}</span>
            </label>
          </div>
          </fieldset>

          {type === 'image' ? (
          <>
            <label className="input-label" htmlFor="image-upload">{t('check.uploadImage')}</label>
            <label
              className={`image-dropzone ${draggingImage ? 'is-dragging' : ''} ${imageFile ? 'has-image' : ''}`}
              htmlFor="image-upload"
              onDragOver={(event) => {
                event.preventDefault();
                setDraggingImage(true);
              }}
              onDragLeave={() => setDraggingImage(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDraggingImage(false);
                selectImage(event.dataTransfer.files[0]);
              }}
            >
              {imagePreviewUrl && imageFile ? (
                <>
                  <img className="image-preview" src={imagePreviewUrl} alt={t('check.imagePreviewAlt')} />
                  <span className="image-file-name">{imageFile.name}</span>
                </>
              ) : (
                <>
                  <span className="image-drop-icon" aria-hidden="true">▧</span>
                  <strong>{t('check.imageDropTitle')}</strong>
                  <span>{t('check.imageDropCopy')}</span>
                </>
              )}
              <input
                ref={imageInputRef}
                id="image-upload"
                className="sr-only"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => selectImage(event.target.files[0])}
              />
            </label>
            <div className="form-meta">
              <span>{t('check.imageLimit')}</span>
              {imageFile && <span>{(imageFile.size / (1024 * 1024)).toFixed(2)} MB</span>}
            </div>
            {imageFile && (
              <button className="remove-image-button" type="button" onClick={removeImage}>
                {t('check.removeImage')}
              </button>
            )}
          </>
        ) : (
          <>
            <label className="input-label" htmlFor="check-content">
              {type === 'url' ? t('check.pasteLink') : t('check.pasteMessage')}
            </label>
            <textarea
              id="check-content"
              value={content}
              onChange={(event) => setContent(event.target.value)}
              placeholder={type === 'url' ? t('check.linkPlaceholder') : t('check.messagePlaceholder')}
              maxLength={5000}
              rows={type === 'url' ? 3 : 6}
              required
              aria-describedby="input-help"
            />
            <div className="form-meta" id="input-help">
              <span>{type === 'url' ? t('check.linkHelp') : t('check.messageHelp')}</span>
              <span>{content.length}/5000</span>
            </div>
          </>
        )}

          {error && <p className="error-message" role="alert">{error}</p>}
          <PrimaryButton className="primary-button" type="submit" disabled={loading || (type === 'image' ? !imageFile : !content.trim())}>
            {loading ? <><span className="spinner" aria-hidden="true" /> {type === 'image' ? t('check.extracting') : t('check.checking')}</> : <>{t('check.checkNow')} <span aria-hidden="true">→</span></>}
          </PrimaryButton>
          {loading && (
            <button
              className="cancel-request-button"
              type="button"
              onClick={() => requestControllerRef.current?.abort()}
            >
              {t('check.cancelRequest')}
            </button>
          )}
          <p className="privacy-note"><span aria-hidden="true">◈</span> {type === 'image' ? t('check.imagePrivacyNote') : t('check.privacyNote')}</p>
        </form>
      </Reveal>

      <div className="result-region" aria-live="polite" aria-busy={loading}>
        {loading && (
          <div className="loading-panel card" role="status">
            <span className="loading-orbit" aria-hidden="true" />
            <div><strong>{type === 'image' ? t('check.extracting') : t('check.loadingTitle')}</strong><span>{t('check.loadingCopy')}</span></div>
          </div>
        )}
        {result && <ResultCard check={result} t={t} />}
      </div>
    </section>
  );
}

function ResultCard({ check, t }) {
  const tone = scoreTone(check.score);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareStatus, setShareStatus] = useState('');
  const [shareError, setShareError] = useState('');

  useEffect(() => {
    if (shareStatus !== 'Copied') return undefined;
    const timeoutId = window.setTimeout(() => setShareStatus(''), 2000);
    return () => window.clearTimeout(timeoutId);
  }, [shareStatus]);

  async function handleShare() {
    setShareBusy(true);
    setShareStatus('');
    setShareError('');
    try {
      const summary = await fetchText(`/api/checks/${encodeURIComponent(check.id)}/share`, t);
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: t('result.shareTitle'), text: summary });
      } else {
        await copyText(summary);
        setShareStatus('Copied');
      }
    } catch (error) {
      if (error.name !== 'AbortError') setShareError(t('result.shareError'));
    } finally {
      setShareBusy(false);
    }
  }

  return (
    <Reveal>
      <article className="result-card card">
      <div className="result-heading">
        <div>
          <p className="eyebrow">{t('result.eyebrow')}</p>
          <h2>{check.source === 'image'
            ? t('result.imageTitle')
            : check.type === 'url' ? t('result.linkTitle') : t('result.messageTitle')}</h2>
        </div>
        <span className={`verdict-pill verdict-pill--${tone}`}>{verdictLabel(check.verdict, t)}</span>
      </div>

      {check.source === 'image' && check.extractedPreview && (
        <Reveal>
        <section className="extracted-preview">
          <h3>{t('result.extractedPreview')}</h3>
          <p>{check.extractedPreview}</p>
        </section>
        </Reveal>
      )}

      <Reveal>
        <div className="score-summary">
          <ScoreGauge score={check.score} tone={tone} label={t('result.scoreAria', '', { score: check.score })} outOf={t('result.outOf')} />
          <div className="score-copy">
            <span className="score-caption">{t('result.riskIndicator')}</span>
            <strong>{verdictLabel(check.verdict, t)}</strong>
            <span className="score-context">{t('result.scoreContext')}</span>
          </div>
        </div>
      </Reveal>

      <div className="result-details">
        <Reveal><section className="detail-section">
          <h3>{t('result.scamType')}</h3>
          <p className="scam-type">{formatLabel(check.scamType, t)}</p>
        </section></Reveal>

        <Reveal><section className="detail-section">
          <h3>{t('result.warningSigns')} <span className="count-badge">{check.flags?.length ?? 0}</span></h3>
          {check.flags?.length ? (
            <ul className="flag-list">
              {check.flags.map((flag, index) => (
                <li className="flag-item" key={`${flag.code}-${index}`}>
                  <span className={`severity-badge severity-badge--${flag.severity ?? 'medium'}`}>
                    {t(`result.severity.${flag.severity ?? 'note'}`, flag.severity ?? 'note')}
                  </span>
                  <span>{t(`result.flags.${flag.code}`, flag.detail ?? flag.code)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-flags">{t('result.noFlags')}</p>
          )}
        </section></Reveal>

        <Reveal><section className="detail-section">
          <h3>{t('result.meaning')}</h3>
          <p className="explanation">{check.explanation}</p>
        </section></Reveal>

        <Reveal><section className="detail-section">
          <h3>{t('result.nextSteps')}</h3>
          <ul className="action-list">
            {(check.recommendedActions ?? []).map((action, index) => (
              <li key={`${action}-${index}`}><span aria-hidden="true">✓</span>{action}</li>
            ))}
          </ul>
        </section></Reveal>
      </div>

      <p className="disclaimer"><span aria-hidden="true">i</span>{t('result.disclaimer')}</p>
      {check.id && (
        <div className="result-actions">
          <button className="share-button" type="button" onClick={handleShare} disabled={shareBusy}>
            {shareBusy ? t('result.preparing') : t('result.shareSummary')}
          </button>
          <span className="share-status" aria-live="polite">{shareStatus ? t('result.copied') : ''}</span>
          {shareError && <span className="share-error" role="alert">{shareError}</span>}
        </div>
      )}
      </article>
    </Reveal>
  );
}

function ScoreGauge({ score, tone, label, outOf }) {
  const shouldReduceMotion = useReducedMotion();
  const [animatedScore, setAnimatedScore] = useState(() => (shouldReduceMotion ? score : 0));

  useEffect(() => {
    if (shouldReduceMotion) {
      setAnimatedScore(score);
      return undefined;
    }

    const controls = animate(0, score, {
      duration: 1,
      ease: 'easeOut',
      onUpdate: setAnimatedScore,
    });
    return () => controls.stop();
  }, [score, shouldReduceMotion]);

  return (
    <div
      className={`score-gauge score-gauge--${tone}`}
      style={{ '--score-percent': `${animatedScore}%` }}
      role="img"
      aria-label={label}
    >
      <div className="score-gauge-inner">
        <span className="score-value">{Math.round(animatedScore)}</span>
        <span className="score-out-of">{outOf}</span>
      </div>
    </div>
  );
}

function HistoryPage({ language, t }) {
  const [checks, setChecks] = useState([]);
  const [historyEnabled, setHistoryEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetchJson('/api/history?limit=50', undefined, t)
      .then((data) => {
        if (active) {
          setChecks(data.checks);
          setHistoryEnabled(data.historyEnabled !== false);
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [language]);

  async function handleDeleteHistory() {
    if (!window.confirm(t('history.deleteConfirm'))) return;
    setError('');
    setDeleting(true);
    try {
      await fetchJson('/api/history', { method: 'DELETE' }, t);
      setChecks([]);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="history-page" aria-labelledby="history-title">
      <div className="page-heading">
        <p className="eyebrow">{t('history.eyebrow')}</p>
        <h1 id="history-title">{t('history.title')}</h1>
        <p>{t('history.description')}</p>
      </div>

      {!historyEnabled && (
        <p className="history-disabled card">{t('history.disabled')}</p>
      )}
      {historyEnabled && !loading && (
        <button className="delete-history-button" type="button" onClick={handleDeleteHistory} disabled={deleting || checks.length === 0}>
          {deleting ? t('history.deleting') : t('history.deleteAll')}
        </button>
      )}
      {loading && <p className="status-message" role="status">{t('history.loading')}</p>}
      {error && <p className="error-message" role="alert">{error}</p>}
      {!loading && !error && historyEnabled && checks.length === 0 && (
        <div className="empty-state card">
          <span className="empty-state-icon" aria-hidden="true">↗</span>
          <h2>{t('history.emptyTitle')}</h2>
          <p>{t('history.emptyDescription')}</p>
          <Link className="secondary-button" to="/">{t('history.firstCheck')}</Link>
        </div>
      )}
      {checks.length > 0 && (
        <ul className="history-list">
          {checks.map((check) => {
            const tone = scoreTone(check.score);
            return (
              <li key={check.id}>
                <Link className="history-item card" to={`/history/${check.id}`} aria-label={t('history.openCheck', '', { type: check.type === 'url' ? t('check.link') : t('check.message'), score: check.score })}>
                  <span className={`history-type-icon history-type-icon--${check.type}`} aria-hidden="true">
                    {check.type === 'url' ? '↗' : '☰'}
                  </span>
                  <span className="history-info">
                    <span className="history-item-title">{check.type === 'url' ? t('history.linkCheck') : t('history.messageCheck')}</span>
                    <span className="history-preview">{check.contentPreview}</span>
                    <time dateTime={check.createdAt}>{new Date(check.createdAt).toLocaleString({ en: 'en', hi: 'hi-IN', kn: 'kn-IN' }[language])}</time>
                  </span>
                  <span className={`history-score history-score--${tone}`}>
                    {check.score}<small>/100</small>
                  </span>
                  <span className="history-arrow" aria-hidden="true">→</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function HistoryDetailPage({ language, t }) {
  const { id } = useParams();
  const [check, setCheck] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    fetchJson(`/api/checks/${encodeURIComponent(id)}`, undefined, t)
      .then((data) => {
        if (active) setCheck(data.result);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [id, language]);

  return (
    <section className="history-detail">
      <button className="back-button" onClick={() => navigate('/history')} type="button">
        <span aria-hidden="true">←</span> {t('history.back')}
      </button>
      {loading && <p className="status-message" role="status">{t('history.loadingResult')}</p>}
      {error && <p className="error-message" role="alert">{error}</p>}
      {check && <ResultCard check={check} t={t} />}
    </section>
  );
}

function NotFoundPage({ t }) {
  return (
    <section className="empty-state card">
      <h1>{t('errors.notFoundTitle')}</h1>
      <Link className="secondary-button" to="/">{t('errors.backToCheck')}</Link>
    </section>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Layout />
    </BrowserRouter>
  );
}
