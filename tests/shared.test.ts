import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  calculateGrade,
  extractDomain,
  extractVisibleText,
  fetchPage,
  fetchResource,
  formatErrorMessage,
  formatOutput,
  hostnameMatches,
  isRestrictedRedirectHost,
  normalizeUrl,
  parseHtml,
  parseHttpUrl,
  writeAssessmentOutput,
  type AssessmentResult,
  type FetchLike,
} from '@hustlelaunch/assessor-shared';

describe('calculateGrade', () => {
  test('maps score boundaries accurately', () => {
    expect(calculateGrade(100)).toBe('A');
    expect(calculateGrade(90)).toBe('A');
    expect(calculateGrade(89)).toBe('B');
    expect(calculateGrade(80)).toBe('B');
    expect(calculateGrade(79)).toBe('C');
    expect(calculateGrade(70)).toBe('C');
    expect(calculateGrade(69)).toBe('D');
    expect(calculateGrade(60)).toBe('D');
    expect(calculateGrade(59)).toBe('F');
    expect(calculateGrade(0)).toBe('F');
  });
});

describe('normalizeUrl', () => {
  test('normalizes valid domains, paths, uppercase schemes, and bare host:port', () => {
    expect(normalizeUrl('example.com')).toBe('https://example.com');
    expect(normalizeUrl('  https://example.com/  ')).toBe('https://example.com');
    expect(normalizeUrl('HTTP://Example.COM/About?x=1')).toBe('http://example.com/About?x=1');
    expect(normalizeUrl('localhost:3000')).toBe('https://localhost:3000');
    expect(normalizeUrl('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(normalizeUrl('127.0.0.1:8080/health')).toBe('https://127.0.0.1:8080/health');
    expect(normalizeUrl('example.com:8443/path')).toBe('https://example.com:8443/path');
    expect(normalizeUrl('[::1]:8080')).toBe('https://[::1]:8080');
  });

  test('rejects empty, malformed, control-char, credential, and non-http(s) URLs', () => {
    const invalidInputs = [
      '',
      '   ',
      'file:///etc/passwd',
      'file:/etc/passwd',
      'FILE:///etc/passwd',
      'javascript:alert(1)',
      'java\tscript:alert(1)',
      'javascript:123',
      'ftp://example.com',
      'data:text/html,<h1>hi</h1>',
      'mailto:test@example.com',
      'http:example.com',
      '//evil.example.com',
      '\\\\evil.example.com',
      '/\\evil.example.com',
      'https://user:pass@example.com',
      'https://trusted.com@evil.example.com',
      'https://',
      'https://.',
      'https://example..com',
      'http://exa mple.com',
      'example.com\r\nX-Test: 1',
      'example.com:99999',
    ];

    for (const input of invalidInputs) {
      expect(() => normalizeUrl(input)).toThrow();
    }
  });
});

describe('URL and HTML helpers', () => {
  test('extractDomain returns lowercase hostname', () => {
    expect(extractDomain('https://Sub.Example.COM:8443/page')).toBe('sub.example.com');
    expect(extractDomain('example.com/path')).toBe('example.com');
  });

  test('isRestrictedRedirectHost catches loopback, link-local, unspecified, and IPv4-mapped IPv6', () => {
    expect(isRestrictedRedirectHost('localhost')).toBe(true);
    expect(isRestrictedRedirectHost('app.localhost')).toBe(true);
    expect(isRestrictedRedirectHost('127.0.0.1')).toBe(true);
    expect(isRestrictedRedirectHost('127.42.0.1')).toBe(true);
    expect(isRestrictedRedirectHost('169.254.169.254')).toBe(true);
    expect(isRestrictedRedirectHost('0.0.0.0')).toBe(true);
    expect(isRestrictedRedirectHost('[::1]')).toBe(true);
    expect(isRestrictedRedirectHost('[::]')).toBe(true);
    expect(isRestrictedRedirectHost('[fe80::1]')).toBe(true);
    // WHATWG URL normalized hex forms for ::ffff:127.0.0.1 and ::ffff:169.254.169.254
    expect(isRestrictedRedirectHost(new URL('http://[::ffff:127.0.0.1]/').hostname)).toBe(true);
    expect(isRestrictedRedirectHost(new URL('http://[::ffff:169.254.169.254]/').hostname)).toBe(
      true,
    );
    expect(isRestrictedRedirectHost(new URL('http://[::ffff:0.0.0.0]/').hostname)).toBe(true);
    expect(isRestrictedRedirectHost('example.com')).toBe(false);
    expect(isRestrictedRedirectHost('93.184.216.34')).toBe(false);
  });

  test('parseHttpUrl ignores non-http(s) links and resolves relative paths', () => {
    const base = new URL('https://example.com/services/');
    expect(parseHttpUrl('/about', 'https://example.com/start')?.href).toBe(
      'https://example.com/about',
    );
    expect(parseHttpUrl('blog', base)?.href).toBe('https://example.com/services/blog');
    expect(parseHttpUrl('123:456', base)?.href).toBe('https://example.com/services/123:456');
    expect(parseHttpUrl('mailto:info@example.com', base)).toBeNull();
    expect(parseHttpUrl('tel:+15551234567', base)).toBeNull();
    expect(parseHttpUrl('javascript:void(0)', base)).toBeNull();
    expect(parseHttpUrl('data:text/plain,hi', base)).toBeNull();
    expect(parseHttpUrl('ftp://example.com/file', base)).toBeNull();
    expect(parseHttpUrl('', base)).toBeNull();
  });

  test('hostnameMatches enforces domain boundary', () => {
    expect(hostnameMatches('x.com', 'x.com')).toBe(true);
    expect(hostnameMatches('mobile.x.com', 'x.com')).toBe(true);
    expect(hostnameMatches('wix.com', 'x.com')).toBe(false);
    expect(hostnameMatches('notyelp.com', 'yelp.com')).toBe(false);
  });

  test('extractVisibleText excludes script, style, and noscript without mutating DOM', () => {
    const $ = parseHtml(
      '<html><body><!-- ignored --><style>.a{color:red}</style><script>const tel="5551234567";</script><noscript><p>enable js</p></noscript><p>Hello <span>World</span></p></body></html>',
    );
    expect(extractVisibleText($).trim()).toBe('Hello World');
    expect($('script').length).toBe(1);
    expect($('style').length).toBe(1);
  });

  test('formatErrorMessage handles Error and non-Error values cleanly', () => {
    expect(formatErrorMessage(new Error('boom'))).toBe('boom');
    expect(formatErrorMessage('plain string')).toBe('plain string');
  });
});

describe('formatOutput and writeAssessmentOutput', () => {
  const sampleResult: AssessmentResult = {
    url: 'https://example.com',
    timestamp: '2026-12-17T00:00:00.000Z',
    score: 82,
    grade: 'B',
    issues: [
      { severity: 'critical', category: 'Meta', message: 'Missing tag', impact: 'High' },
      { severity: 'warning', category: 'Links', message: 'Few links', impact: 'Medium' },
      { severity: 'info', category: 'Social', message: 'Add OG tags', impact: 'Low' },
    ],
    recommendations: ['Add meta description'],
    details: { ok: true },
  };

  test('formats json and pretty outputs and rejects invalid formats', () => {
    const jsonOut = formatOutput(sampleResult, 'json');
    expect(JSON.parse(jsonOut).score).toBe(82);

    const prettyOut = formatOutput(sampleResult, 'pretty');
    expect(prettyOut).toContain('Assessment Report: https://example.com');
    expect(prettyOut).toContain('Score: 82/100 (Grade: B)');
    expect(prettyOut).toContain('🔴 [Meta] Missing tag');
    expect(prettyOut).toContain('🟡 [Links] Few links');
    expect(prettyOut).toContain('🔵 [Social] Add OG tags');
    expect(prettyOut).toContain('1. Add meta description');

    expect(() => formatOutput(sampleResult, 'xml' as 'json')).toThrow(/Invalid output format/);
  });

  test('writeAssessmentOutput writes to file, rejects empty path, and returns exit code', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'hl-assessors-test-'));
    try {
      const outFile = join(dir, 'report.json');
      const code = await writeAssessmentOutput(sampleResult, { format: 'json', output: outFile });
      expect(code).toBe(0);
      const written = JSON.parse(await readFile(outFile, 'utf8'));
      expect(written.grade).toBe('B');

      const failingCode = await writeAssessmentOutput(
        { ...sampleResult, score: 45, grade: 'F' },
        { format: 'pretty', output: join(dir, 'fail.txt') },
      );
      expect(failingCode).toBe(1);

      await expect(
        writeAssessmentOutput(sampleResult, { format: 'json', output: '' }),
      ).rejects.toThrow(/Output file path cannot be empty/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('fetchPage and fetchResource (offline mocks)', () => {
  test('fetches valid 200 response and handles non-2xx errors cleanly (with and without statusText)', async () => {
    const okFetch: FetchLike = async () =>
      new Response('<html><body>OK</body></html>', { status: 200, statusText: 'OK' });
    const res = await fetchPage('example.com', { fetchImpl: okFetch });
    expect(res.html).toContain('OK');
    expect(res.status).toBe(200);
    expect(res.finalUrl).toBe('https://example.com');

    const notFoundEmptyStatus: FetchLike = async () =>
      new Response('missing', { status: 404, statusText: '' });
    await expect(fetchPage('example.com', { fetchImpl: notFoundEmptyStatus })).rejects.toThrow(
      /^HTTP 404$/,
    );

    const serverErr: FetchLike = async () =>
      new Response('err', { status: 503, statusText: 'Service Unavailable' });
    await expect(fetchPage('example.com', { fetchImpl: serverErr })).rejects.toThrow(
      /^HTTP 503 Service Unavailable$/,
    );

    const nonThrowing = await fetchResource('example.com/robots.txt', {
      fetchImpl: notFoundEmptyStatus,
      throwOnHttpError: false,
    });
    expect(nonThrowing.ok).toBe(false);
    expect(nonThrowing.status).toBe(404);
  });

  test('follows relative & cross-protocol redirects manually, cancels redirect bodies, and reflects finalUrl', async () => {
    const seenUrls: string[] = [];
    let redirectBodyCanceled = false;

    const redirectFetch: FetchLike = async (input) => {
      const url = String(input);
      seenUrls.push(url);
      if (seenUrls.length === 1) {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('redirecting'));
          },
          cancel() {
            redirectBodyCanceled = true;
          },
        });
        return new Response(body, {
          status: 301,
          headers: { location: '/landing' },
        });
      }
      if (seenUrls.length === 2) {
        return new Response('', {
          status: 302,
          headers: { location: 'http://example.com/final' },
        });
      }
      return new Response('<html><body>Final</body></html>', { status: 200 });
    };

    const res = await fetchPage('https://example.com', { fetchImpl: redirectFetch });
    expect(redirectBodyCanceled).toBe(true);
    expect(seenUrls).toEqual([
      'https://example.com',
      'https://example.com/landing',
      'http://example.com/final',
    ]);
    expect(res.finalUrl).toBe('http://example.com/final');
  });

  test('rejects too many redirects and blocks SSRF pivots while permitting direct localhost targets', async () => {
    const loopFetch: FetchLike = async () =>
      new Response('', { status: 302, headers: { location: 'https://example.com/loop' } });
    await expect(
      fetchPage('https://example.com', { fetchImpl: loopFetch, maxRedirects: 2 }),
    ).rejects.toThrow(/Too many redirects/);

    const pivotTargets = [
      'http://127.0.0.1:8080/admin',
      'http://localhost:3000/',
      'http://[::1]:8080/',
      'http://[::ffff:127.0.0.1]/',
      'http://169.254.169.254/latest/meta-data/',
      'http://0.0.0.0/',
    ];

    for (const target of pivotTargets) {
      const ssrfFetch: FetchLike = async () =>
        new Response('', { status: 302, headers: { location: target } });
      await expect(fetchPage('https://public.example.com', { fetchImpl: ssrfFetch })).rejects.toThrow(
        /restricted host/i,
      );
    }

    // Direct CLI target against local dev server remains allowed
    const localFetch: FetchLike = async () => new Response('<html><body>Dev</body></html>', { status: 200 });
    const localRes = await fetchPage('http://localhost:3000', { fetchImpl: localFetch });
    expect(localRes.finalUrl).toBe('http://localhost:3000');
  });

  test('enforces maxBytes on Content-Length and streaming body, and enforces timeoutMs', async () => {
    const oversizedHeaderFetch: FetchLike = async () =>
      new Response('tiny', { status: 200, headers: { 'content-length': '2048' } });
    await expect(
      fetchPage('https://example.com', { fetchImpl: oversizedHeaderFetch, maxBytes: 1024 }),
    ).rejects.toThrow(/Response too large/);

    let streamCanceled = false;
    const oversizedStreamFetch: FetchLike = async () => {
      let sent = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent++;
          controller.enqueue(new Uint8Array(600));
          if (sent >= 5) {
            controller.close();
          }
        },
        cancel() {
          streamCanceled = true;
        },
      });
      return new Response(stream, { status: 200 });
    };
    await expect(
      fetchPage('https://example.com', { fetchImpl: oversizedStreamFetch, maxBytes: 1024 }),
    ).rejects.toThrow(/exceeded 1024 byte limit/);
    expect(streamCanceled).toBe(true);

    const slowFetch: FetchLike = async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason ?? new DOMException('Timed out', 'TimeoutError'));
        });
      });
    await expect(
      fetchPage('https://example.com', { fetchImpl: slowFetch, timeoutMs: 25 }),
    ).rejects.toThrow(/timed out/i);
  });
});
