import { NextRequest, NextResponse } from 'next/server';
import dns from 'node:dns/promises';
import net from 'node:net';

export const dynamic = 'force-dynamic';

const SHORTENER_DOMAINS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'rb.gy',
  'is.gd',
  'cutt.ly',
  'ow.ly',
  'buff.ly',
  'shorturl.at',
  'rebrand.ly',
]);

const SUSPICIOUS_TLDS = new Set([
  '.su',
  '.tk',
  '.ml',
  '.ga',
  '.cf',
  '.gq',
  '.zip',
  '.mov',
  '.xyz',
  '.top',
  '.click',
  '.monster',
  '.rest',
]);

const CREDENTIAL_KEYWORDS = [
  'login',
  'signin',
  'sign-in',
  'verify',
  'verification',
  'password',
  'reset',
  'auth',
  'wire',
  'invoice',
  'urgent',
  'wallet',
  'account',
  'billing',
  'secure',
  'update',
  'confirm',
  'suspended',
];

const BRAND_TOKENS = [
  'google',
  'microsoft',
  'office',
  'paypal',
  'apple',
  'amazon',
  'netflix',
  'bank',
  'chase',
  'dhl',
  'fedex',
  'stripe',
  'dropbox',
  'linkedin',
];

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

export interface LinkInspectionResult {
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

function defangUrl(raw: string): string {
  return raw
    .replace(/^https:\/\//i, 'hxxps://')
    .replace(/^http:\/\//i, 'hxxp://')
    .replace(/\./g, '[.]');
}

function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe80')) return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateIp(normalized.slice(7));
    }
    return false;
  }
  return true;
}

async function isHostSafeToProbe(hostname: string): Promise<boolean> {
  const cleanHost = hostname.toLowerCase();
  if (
    cleanHost === 'localhost' ||
    cleanHost.endsWith('.local') ||
    cleanHost.endsWith('.internal')
  ) {
    return false;
  }
  if (net.isIP(cleanHost)) {
    return !isPrivateIp(cleanHost);
  }
  try {
    const records = await dns.lookup(cleanHost, { all: true });
    if (!records.length) return false;
    return records.every((r) => !isPrivateIp(r.address));
  } catch {
    return false;
  }
}

async function traceRedirectsSafely(startUrl: string, maxHops = 3): Promise<RedirectHop[]> {
  const hops: RedirectHop[] = [];
  let current = startUrl;

  for (let i = 0; i < maxHops; i++) {
    let parsed: URL;
    try {
      parsed = new URL(current);
    } catch {
      break;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') break;

    const safe = await isHostSafeToProbe(parsed.hostname);
    if (!safe) break;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);

    try {
      const res = await fetch(current, {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'AEGIS-TRACE-Sandbox/1.0' },
      });

      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        const nextUrl = new URL(location, current).toString();
        hops.push({
          url: nextUrl,
          defangedUrl: defangUrl(nextUrl),
          status: res.status,
        });
        current = nextUrl;
      } else {
        break;
      }
    } catch {
      break;
    } finally {
      clearTimeout(timeout);
    }
  }

  return hops;
}

function analyzeStaticUrl(rawUrl: string): {
  hostname: string;
  protocol: string;
  isShortened: boolean;
  riskScore: number;
  flags: LinkFlag[];
} {
  const flags: LinkFlag[] = [];
  let riskScore = 0;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      hostname: 'invalid',
      protocol: 'unknown',
      isShortened: false,
      riskScore: 40,
      flags: [
        {
          label: 'Malformed URL',
          severity: 'warning',
          detail: 'Could not parse URL syntax cleanly.',
        },
      ],
    };
  }

  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  const fullLower = `${hostname}${parsed.pathname}${parsed.search}`.toLowerCase();
  const isShortened = SHORTENER_DOMAINS.has(hostname);

  if (protocol !== 'https:' && protocol !== 'http:') {
    riskScore += 65;
    flags.push({
      label: 'Unsafe Scheme',
      severity: 'critical',
      detail: `Uses non-web protocol "${protocol}".`,
    });
  } else if (protocol === 'http:') {
    riskScore += 18;
    flags.push({
      label: 'Unencrypted HTTP',
      severity: 'warning',
      detail: 'No TLS encryption — credentials or traffic can be intercepted.',
    });
  }

  if (isShortened) {
    riskScore += 25;
    flags.push({
      label: 'URL Shortener',
      severity: 'warning',
      detail: `${hostname} hides the true destination domain.`,
    });
  }

  if (net.isIP(hostname)) {
    riskScore += 45;
    flags.push({
      label: 'Direct IP Host',
      severity: 'critical',
      detail: 'Uses a raw IP address instead of a legitimate domain name.',
    });
  }

  if (hostname.includes('xn--')) {
    riskScore += 50;
    flags.push({
      label: 'Punycode Homograph',
      severity: 'critical',
      detail: 'Internationalized domain may visually impersonate a trusted brand.',
    });
  }

  const dotCount = (hostname.match(/\./g) || []).length;
  if (dotCount >= 4) {
    riskScore += 22;
    flags.push({
      label: 'Excessive Subdomains',
      severity: 'warning',
      detail: `Contains ${dotCount} dot-separated labels, commonly used to hide the real root domain.`,
    });
  }

  for (const tld of Array.from(SUSPICIOUS_TLDS)) {
    if (hostname.endsWith(tld)) {
      riskScore += 28;
      flags.push({
        label: 'High-Risk TLD',
        severity: 'warning',
        detail: `Top-level domain "${tld}" is frequently abused in phishing campaigns.`,
      });
      break;
    }
  }

  // Digit-for-letter lookalike substitution (e.g. bi11ing, paypa1, g00gle)
  const domainMain = hostname.replace(/^www\./, '').split('.')[0] || '';
  if (/[a-z][01][a-z]|[01][a-z]{2,}|[a-z]{2,}[01]/.test(domainMain)) {
    riskScore += 35;
    flags.push({
      label: 'Typosquat / Lookalike',
      severity: 'critical',
      detail: `Domain "${domainMain}" uses digit substitutions (0/1) typical of impersonation domains.`,
    });
  }

  const matchedBrand = BRAND_TOKENS.find((b) => domainMain.includes(b) && !hostname.endsWith(`${b}.com`));
  if (matchedBrand) {
    riskScore += 32;
    flags.push({
      label: 'Brand Impersonation Hint',
      severity: 'critical',
      detail: `Contains "${matchedBrand}" outside its canonical domain.`,
    });
  }

  const matchedKeywords = CREDENTIAL_KEYWORDS.filter((kw) => fullLower.includes(kw));
  if (matchedKeywords.length > 0) {
    riskScore += Math.min(30, matchedKeywords.length * 10);
    flags.push({
      label: 'Credential Lure Keywords',
      severity: matchedKeywords.length >= 2 ? 'critical' : 'warning',
      detail: `Detected sensitive terms: ${matchedKeywords.slice(0, 4).join(', ')}.`,
    });
  }

  return {
    hostname,
    protocol,
    isShortened,
    riskScore: Math.min(100, riskScore),
    flags,
  };
}

function classifyScore(score: number): {
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  verdict: string;
} {
  if (score >= 75) return { severity: 'CRITICAL', verdict: 'High-confidence phishing or malicious link' };
  if (score >= 50) return { severity: 'HIGH', verdict: 'Dangerous link — do not open outside sandbox' };
  if (score >= 25) return { severity: 'MEDIUM', verdict: 'Suspicious link — verify sender before clicking' };
  return { severity: 'LOW', verdict: 'No obvious phishing indicators detected' };
}

export async function POST(request: NextRequest) {
  let rawUrls: string[] = [];
  let followRedirects = true;

  try {
    const body = await request.json();
    if (typeof body.url === 'string' && body.url.trim()) {
      rawUrls = [body.url.trim()];
    } else if (Array.isArray(body.urls)) {
      rawUrls = body.urls
        .filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0)
        .map((u: string) => u.trim());
    }
    if (typeof body.followRedirects === 'boolean') {
      followRedirects = body.followRedirects;
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const uniqueUrls = Array.from(new Set(rawUrls)).slice(0, 5);
  if (uniqueUrls.length === 0) {
    return NextResponse.json({ error: 'At least one URL is required' }, { status: 400 });
  }

  const results: LinkInspectionResult[] = await Promise.all(
    uniqueUrls.map(async (url) => {
      const staticResult = analyzeStaticUrl(url);
      let redirectChain: RedirectHop[] = [];
      let totalScore = staticResult.riskScore;
      const flags = [...staticResult.flags];

      if (followRedirects && staticResult.isShortened) {
        redirectChain = await traceRedirectsSafely(url, 3);
        if (redirectChain.length > 0) {
          const finalUrl = redirectChain[redirectChain.length - 1].url;
          const finalStatic = analyzeStaticUrl(finalUrl);
          if (finalStatic.riskScore > 0) {
            totalScore = Math.min(100, Math.max(totalScore, finalStatic.riskScore + 10));
            flags.push(...finalStatic.flags);
          }
        }
      }

      const { severity, verdict } = classifyScore(totalScore);
      const finalDestination =
        redirectChain.length > 0
          ? redirectChain[redirectChain.length - 1].defangedUrl
          : null;

      return {
        originalUrl: url,
        defangedUrl: defangUrl(url),
        hostname: staticResult.hostname,
        protocol: staticResult.protocol,
        isShortened: staticResult.isShortened,
        riskScore: totalScore,
        severity,
        verdict,
        redirectChain,
        finalDestination,
        flags,
      };
    }),
  );

  return NextResponse.json({ results });
}
