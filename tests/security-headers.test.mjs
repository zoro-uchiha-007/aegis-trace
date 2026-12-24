import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import nextConfig from '../next.config.mjs';

const ROOT = process.cwd();

function getSourceFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...getSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

test('next.config.mjs configures required HTTP security headers', async () => {
  assert.equal(typeof nextConfig.headers, 'function');
  const rules = await nextConfig.headers();
  assert.ok(rules.length > 0, 'Expected at least one header rule');

  const headerMap = new Map(
    rules[0].headers.map((h) => [h.key.toLowerCase(), h.value]),
  );

  assert.ok(
    headerMap.get('content-security-policy')?.includes("default-src 'self'"),
    'Missing CSP default-src self directive',
  );
  assert.equal(headerMap.get('x-content-type-options'), 'nosniff');
  assert.equal(headerMap.get('x-frame-options'), 'DENY');
  assert.equal(
    headerMap.get('referrer-policy'),
    'strict-origin-when-cross-origin',
  );
});

test('middleware.ts applies required security headers on responses', () => {
  const mw = fs.readFileSync(path.join(ROOT, 'src', 'middleware.ts'), 'utf8');
  assert.ok(mw.includes('Content-Security-Policy'));
  assert.ok(mw.includes('X-Content-Type-Options'));
  assert.ok(mw.includes('nosniff'));
  assert.ok(mw.includes('X-Frame-Options'));
  assert.ok(mw.includes('Referrer-Policy'));
  assert.ok(mw.includes('applySecurityHeaders('));
});

test('no hardcoded JWT secrets or public service role keys exist in src/', () => {
  const jwtPattern = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;
  for (const file of getSourceFiles(path.join(ROOT, 'src'))) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      jwtPattern.test(content),
      false,
      `Hardcoded JWT detected in ${file}`,
    );
    assert.equal(
      content.includes('NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY'),
      false,
      `Service role key must never be NEXT_PUBLIC_ in ${file}`,
    );
  }
});

test('browser client never bundles NEXT_PUBLIC_SUPABASE_ANON_KEY or JWTs into client chunks', () => {
  const clientFile = fs.readFileSync(
    path.join(ROOT, 'src', 'lib', 'supabase', 'client.ts'),
    'utf8',
  );
  assert.equal(
    clientFile.includes('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    false,
    'src/lib/supabase/client.ts must not reference NEXT_PUBLIC_SUPABASE_ANON_KEY',
  );

  const chunksDir = path.join(ROOT, '.next', 'static', 'chunks');
  if (!fs.existsSync(chunksDir)) return;

  const jwtPattern = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;
  for (const file of getSourceFiles(chunksDir)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      jwtPattern.test(content),
      false,
      `JWT token exposed in client chunk: ${path.relative(ROOT, file)}`,
    );
  }
});
