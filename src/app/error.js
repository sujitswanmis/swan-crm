'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Home,
  Laptop,
  LogIn,
  Mail,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import styles from './error.module.css';

const SUPPORT_EMAIL = 'sales@supujacreations.com';

export default function ErrorBoundary({ error, reset }) {
  const [copied, setCopied] = useState(false);
  const [showMailChooser, setShowMailChooser] = useState(false);

  const isChunkError = Boolean(
    error?.name === 'ChunkLoadError' ||
      error?.message?.includes('Loading chunk') ||
      error?.message?.includes('Failed to fetch dynamically imported module')
  );

  useEffect(() => {
    console.error('Next.js Client Runtime Error Caught:', error);

    if (isChunkError) {
      // Auto-reload once on chunk mismatch after fresh deployment
      try {
        const hasAutoReloaded = sessionStorage.getItem('chunk_auto_reloaded');
        if (!hasAutoReloaded) {
          sessionStorage.setItem('chunk_auto_reloaded', 'true');
          window.location.reload();
        }
      } catch (_e) {}
    }
  }, [error, isChunkError]);

  const handleHardReload = () => {
    try {
      sessionStorage.removeItem('chunk_auto_reloaded');
      if ('caches' in window) {
        caches.keys().then((names) => {
          names.forEach((name) => caches.delete(name));
        });
      }
    } catch (_e) {}
    window.location.reload();
  };

  const buildErrorReport = () => {
    const msg = error?.message || String(error || 'Unknown client runtime error');
    const istTimestamp = new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'medium',
    });
    return [
      'SPC Workspace Error Report',
      `Message: ${msg}`,
      error?.digest ? `Digest: ${error.digest}` : null,
      `URL: ${typeof window !== 'undefined' ? window.location.href : 'N/A'}`,
      `Time (IST): ${istTimestamp}`,
      `Browser: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'N/A'}`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(buildErrorReport());
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (_e) {}
  };

  const buildMailPayload = () => {
    const shortMsg = (error?.message || 'Workspace Page Error')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    return {
      subject: `[SPC Workspace Error] ${shortMsg}`,
      body: buildErrorReport(),
    };
  };

  const handleOpenMailOption = (channel) => {
    const { subject, body } = buildMailPayload();
    const encodedTo = encodeURIComponent(SUPPORT_EMAIL);
    const encodedSubject = encodeURIComponent(subject);
    const encodedBody = encodeURIComponent(body);

    if (channel === 'gmail') {
      window.open(
        `https://mail.google.com/mail/?view=cm&fs=1&to=${encodedTo}&su=${encodedSubject}&body=${encodedBody}`,
        '_blank',
        'noopener,noreferrer'
      );
    } else if (channel === 'outlook-web') {
      window.open(
        `https://outlook.office.com/mail/deeplink/compose?to=${encodedTo}&subject=${encodedSubject}&body=${encodedBody}`,
        '_blank',
        'noopener,noreferrer'
      );
    } else {
      window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodedSubject}&body=${encodedBody}`;
    }
    setShowMailChooser(false);
  };

  const errorMessage = error?.message?.trim();

  return (
    <main className={styles.screen}>
      <section className={styles.card} role="alert" aria-live="assertive">
        <header className={styles.topBar}>
          <span className={styles.brand}>
            <span className={styles.brandMark} aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/supuja-logo.png"
                alt=""
                className={styles.brandLogo}
              />
            </span>
            <span>SPC Workspace</span>
          </span>
          <span
            className={`${styles.statusPill} ${isChunkError ? styles.statusPillUpdate : ''}`}
          >
            {isChunkError ? 'Update Ready' : 'Workspace Recovery'}
          </span>
        </header>

        <div className={styles.hero}>
          <div
            className={`${styles.iconWrap} ${isChunkError ? styles.iconWrapUpdate : ''}`}
            aria-hidden="true"
          >
            {isChunkError ? <Sparkles size={28} /> : <AlertTriangle size={28} />}
          </div>

          <h1 className={styles.title}>
            {isChunkError
              ? 'New Workspace Update Available'
              : 'Something went wrong loading this page'}
          </h1>

          <p className={styles.subtitle}>
            {isChunkError
              ? 'A newer version of SPC Workspace was deployed. Refresh once to load the updated modules cleanly.'
              : 'A temporary display error interrupted this view. Your saved data is safe — try reloading this section or refreshing the workspace.'}
          </p>
        </div>

        {(errorMessage || error?.digest) && (
          <details className={styles.detailsBox}>
            <summary className={styles.detailsSummary}>
              <span className={styles.detailsSummaryLeft}>
                <ChevronDown size={15} className={styles.detailsChevron} aria-hidden="true" />
                <span>Technical Details</span>
              </span>
              {error?.digest && <span className={styles.digestTag}>#{error.digest}</span>}
            </summary>
            <div className={styles.detailsBody}>
              <pre className={styles.errorCode}>
                {errorMessage || 'Unexpected client error'}
              </pre>
              <div className={styles.copyRow}>
                <button
                  type="button"
                  onClick={handleCopyReport}
                  className={`${styles.copyBtn} ${copied ? styles.copyBtnCopied : ''}`}
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  {copied ? 'Copied' : 'Copy Error Report'}
                </button>
              </div>
            </div>
          </details>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            onClick={handleHardReload}
            className={styles.btnPrimary}
          >
            <RefreshCw size={16} />
            Refresh Workspace
          </button>

          {typeof reset === 'function' && !isChunkError && (
            <button
              type="button"
              onClick={() => reset()}
              className={styles.btnSecondary}
            >
              <RotateCcw size={16} />
              Try Again
            </button>
          )}

          {!isChunkError && (
            <button
              type="button"
              onClick={() => setShowMailChooser((prev) => !prev)}
              aria-expanded={showMailChooser}
              className={`${styles.btnSecondary} ${showMailChooser ? styles.btnSecondaryActive : ''}`}
            >
              <Mail size={16} />
              Send Error via Mail
            </button>
          )}
        </div>

        {!isChunkError && showMailChooser && (
          <div className={styles.mailChooser} role="region" aria-label="Choose mail option">
            <div className={styles.mailChooserHeader}>
              <span className={styles.mailChooserTitle}>
                Send to <strong>{SUPPORT_EMAIL}</strong> via:
              </span>
              <button
                type="button"
                onClick={() => setShowMailChooser(false)}
                className={styles.mailChooserClose}
                aria-label="Close mail options"
              >
                <X size={14} />
              </button>
            </div>

            <div className={styles.mailOptionGrid}>
              <button
                type="button"
                onClick={() => handleOpenMailOption('gmail')}
                className={styles.mailOptionBtn}
              >
                <ExternalLink size={15} />
                <span>Gmail (Browser)</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenMailOption('outlook-web')}
                className={styles.mailOptionBtn}
              >
                <ExternalLink size={15} />
                <span>Outlook Web (Browser)</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenMailOption('app')}
                className={styles.mailOptionBtn}
              >
                <Laptop size={15} />
                <span>Default Mail App</span>
              </button>
            </div>
          </div>
        )}

        <footer className={styles.footerLinks}>
          <button
            type="button"
            onClick={() => {
              window.location.href = '/';
            }}
            className={styles.linkBtn}
          >
            <Home size={14} />
            Go to Home
          </button>

          <button
            type="button"
            onClick={() => {
              window.location.href = '/login';
            }}
            className={styles.linkBtn}
          >
            <LogIn size={14} />
            Back to Login
          </button>
        </footer>
      </section>
    </main>
  );
}

