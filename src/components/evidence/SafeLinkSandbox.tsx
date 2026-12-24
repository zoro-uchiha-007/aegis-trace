'use client';

import React, { useState, useEffect } from 'react';

interface LinkFlag {
  label: string;
  severity: 'info' | 'warning' | 'critical';
  detail: string;
}

interface RedirectHop {
  url: string;
  defangedUrl: string;
  status: number;
}

interface LinkInspectionResult {
  originalUrl: string;
  defangedUrl: string;
  hostname: string;
  protocol: string;
  isShortened: boolean;
  riskScore: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  verdict: string;
  redirectChain: RedirectHop[];
  finalDestination: string | null;
  flags: LinkFlag[];
}

interface SafeLinkSandboxProps {
  urls?: string[];
  compact?: boolean;
}

export const SafeLinkSandbox: React.FC<SafeLinkSandboxProps> = ({
  urls = [],
  compact = false,
}) => {
  const [manualUrl, setManualUrl] = useState('');
  const [results, setResults] = useState<LinkInspectionResult[]>([]);
  const [isInspecting, setIsInspecting] = useState(false);
  const [error, setError] = useState('');
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const inspectUrls = async (targetUrls: string[]) => {
    const cleaned = Array.from(new Set(targetUrls.map((u) => u.trim()).filter(Boolean))).slice(0, 5);
    if (cleaned.length === 0) return;

    setIsInspecting(true);
    setError('');
    try {
      const res = await fetch('/api/links/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: cleaned, followRedirects: true }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Failed to inspect URL(s)');
        return;
      }
      setResults(data.results || []);
    } catch {
      setError('Unable to reach sandbox inspection endpoint.');
    } finally {
      setIsInspecting(false);
    }
  };

  useEffect(() => {
    if (urls.length > 0) {
      inspectUrls(urls);
    } else {
      setResults([]);
    }
  }, [urls.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const candidate = manualUrl.trim();
    if (!candidate) return;
    inspectUrls([candidate]);
  };

  const handleCopy = (defanged: string) => {
    navigator.clipboard?.writeText(defanged).catch(() => {});
    setCopiedUrl(defanged);
    setTimeout(() => setCopiedUrl(null), 1500);
  };

  const severityBadge = (severity: LinkInspectionResult['severity']) => {
    switch (severity) {
      case 'CRITICAL':
        return 'bg-error-container/30 text-error border-error/30';
      case 'HIGH':
        return 'bg-error-container/20 text-error border-error/25';
      case 'MEDIUM':
        return 'bg-secondary-container/30 text-secondary border-secondary/30';
      default:
        return 'bg-tertiary/10 text-tertiary border-tertiary/20';
    }
  };

  return (
    <div className="rounded-xl border border-outline-variant/20 bg-surface-container p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider font-code-sm text-on-surface flex items-center gap-1.5">
          <span className="material-symbols-outlined text-primary" style={{ fontSize: '15px' }}>
            shield_lock
          </span>
          Safe Link Sandbox Preview
        </span>
        <span className="text-[9px] font-mono text-tertiary px-1.5 py-0.5 rounded bg-tertiary/10 border border-tertiary/20">
          DEFANGED · NO-CLICK
        </span>
      </div>

      {/* Manual URL check input */}
      <form onSubmit={handleManualSubmit} className="flex items-center gap-1.5">
        <input
          type="text"
          value={manualUrl}
          onChange={(e) => setManualUrl(e.target.value)}
          placeholder="Paste suspicious URL to inspect safely..."
          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/25 text-[11px] font-mono text-on-surface placeholder:text-outline focus:outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={isInspecting || !manualUrl.trim()}
          className="px-2.5 py-1.5 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary border border-primary/30 text-[10px] font-bold uppercase tracking-wide disabled:opacity-50 transition-all flex-shrink-0"
        >
          {isInspecting ? 'Scanning...' : 'Inspect'}
        </button>
      </form>

      {error && (
        <div className="text-[10px] text-error bg-error-container/20 border border-error/25 rounded-lg px-2.5 py-1.5">
          {error}
        </div>
      )}

      {isInspecting && results.length === 0 && (
        <div className="text-[10px] text-on-surface-variant font-code-sm py-2 flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          Inspecting link headers &amp; phishing indicators server-side...
        </div>
      )}

      {results.length === 0 && !isInspecting && !compact && (
        <div className="text-[10px] text-outline font-code-sm">
          Extracted email links will appear here defanged (unclickable) with redirect tracing and risk analysis.
        </div>
      )}

      {results.length > 0 && (
        <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
          {results.map((item) => (
            <div
              key={item.originalUrl}
              className="rounded-lg border border-outline-variant/20 bg-surface-container-low p-2.5 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <code className="text-[10px] font-mono text-on-surface break-all select-all leading-snug">
                  {item.defangedUrl}
                </code>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopy(item.defangedUrl)}
                    title="Copy defanged URL"
                    className="p-1 rounded hover:bg-surface-container-high text-on-surface-variant hover:text-primary transition-colors"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>
                      {copiedUrl === item.defangedUrl ? 'check' : 'content_copy'}
                    </span>
                  </button>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${severityBadge(item.severity)}`}
                  >
                    {item.riskScore}% {item.severity}
                  </span>
                </div>
              </div>

              <div className="text-[10px] text-on-surface-variant">{item.verdict}</div>

              {item.redirectChain.length > 0 && (
                <div className="text-[10px] font-mono bg-surface-container rounded p-1.5 border border-outline-variant/15 space-y-0.5">
                  <div className="text-[9px] uppercase text-secondary font-bold">
                    Redirect Chain ({item.redirectChain.length} hop{item.redirectChain.length > 1 ? 's' : ''})
                  </div>
                  {item.redirectChain.map((hop, idx) => (
                    <div key={`${hop.url}-${idx}`} className="text-on-surface-variant break-all">
                      <span className="text-primary">→ [{hop.status}]</span> {hop.defangedUrl}
                    </div>
                  ))}
                </div>
              )}

              {item.flags.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {item.flags.map((flag, idx) => (
                    <span
                      key={`${flag.label}-${idx}`}
                      title={flag.detail}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold border ${
                        flag.severity === 'critical'
                          ? 'bg-error-container/25 text-error border-error/25'
                          : 'bg-secondary-container/25 text-secondary border-secondary/25'
                      }`}
                    >
                      {flag.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
