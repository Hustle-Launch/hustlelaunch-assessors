import { writeFile } from 'node:fs/promises';
import * as cheerio from 'cheerio/slim';

export type OutputFormat = 'json' | 'pretty';

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface FetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  fetchImpl?: FetchLike;
}

export interface AssessorOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  fetchImpl?: FetchLike;
}

export interface AssessmentResult<TDetails = Record<string, unknown>> {
  url: string;
  timestamp: string;
  score: number;
  grade: string;
  issues: Issue[];
  recommendations: string[];
  details: TDetails;
}

export interface Issue {
  severity: 'critical' | 'warning' | 'info';
  category: string;
  message: string;
  impact: string;
}

export interface FetchResourceResult {
  text: string;
  status: number;
  ok: boolean;
  headers: Headers;
  loadTime: number;
  finalUrl: string;
}

export interface FetchPageResult {
  html: string;
  status: number;
  headers: Headers;
  loadTime: number;
  finalUrl: string;
}

export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_REDIRECTS = 5;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const CONTROL_OR_WHITESPACE_RE = /[\u0000-\u001F\u007F\s]/;
const BARE_HOST_PORT_RE = /^([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*):(\d{1,5})$/;
const BARE_IPV6_HOST_RE = /^\[[0-9a-fA-F:]+\](?::(\d{1,5}))?$/;

export function calculateGrade(score: number): string {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.name;
  }
  return String(error);
}

function isValidPort(portStr: string): boolean {
  const port = Number(portStr);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function isBareHostWithPort(authority: string): boolean {
  const ipv6Match = BARE_IPV6_HOST_RE.exec(authority);
  if (ipv6Match) {
    return ipv6Match[1] === undefined || isValidPort(ipv6Match[1]);
  }
  const hostPortMatch = BARE_HOST_PORT_RE.exec(authority);
  if (!hostPortMatch) return false;
  const [, host, port] = hostPortMatch;
  if (!isValidPort(port)) return false;
  return host.toLowerCase() === 'localhost' || host.includes('.');
}

export function normalizeUrl(input: string): string {
  if (typeof input !== 'string') {
    throw new Error('URL must be a non-empty string');
  }

  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('URL cannot be empty');
  }

  if (CONTROL_OR_WHITESPACE_RE.test(trimmed)) {
    throw new Error('URL contains invalid whitespace or control characters');
  }

  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    throw new Error('URL must include a hostname and use http: or https:');
  }

  let candidate: string;
  if (/^https?:\/\//i.test(trimmed)) {
    candidate = trimmed;
  } else {
    const authorityPart = trimmed.split(/[/?#]/, 1)[0];
    if (authorityPart.includes(':')) {
      if (isBareHostWithPort(authorityPart)) {
        candidate = `https://${trimmed}`;
      } else {
        const schemeMatch = /^([a-zA-Z][a-zA-Z\d+\-.]*):/.exec(trimmed);
        if (schemeMatch) {
          throw new Error(
            `Invalid URL protocol "${schemeMatch[1].toLowerCase()}:": only http: and https: are supported`,
          );
        }
        throw new Error(`Invalid URL: "${trimmed}"`);
      }
    } else {
      candidate = `https://${trimmed}`;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid URL: "${trimmed}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Invalid URL protocol "${parsed.protocol}": only http: and https: are supported`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not supported');
  }

  const host = parsed.hostname;
  if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
    throw new Error(`Invalid hostname in URL: "${trimmed}"`);
  }

  return parsed.pathname === '/' && !parsed.search && !parsed.hash
    ? parsed.origin
    : parsed.href;
}

export function extractDomain(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.toLowerCase();
  } catch {
    return url.replace(/^https?:\/\//i, '').split(/[/?#:]/, 1)[0].toLowerCase();
  }
}

export function isRestrictedRedirectHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h === '0.0.0.0' || h === '::' || h === '::1') return true;
  if (/^127(?:\.\d{1,3}){3}$/.test(h)) return true;
  if (/^169\.254(?:\.\d{1,3}){2}$/.test(h)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(h)) return true;

  if (h.startsWith('::ffff:')) {
    const tail = h.slice('::ffff:'.length);
    if (
      tail === '0.0.0.0' ||
      tail === '0:0' ||
      tail.startsWith('127.') ||
      tail.startsWith('169.254.') ||
      /^7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(tail) ||
      /^a9fe:[0-9a-f]{1,4}$/.test(tail)
    ) {
      return true;
    }
  }

  return false;
}

export interface DomNode {
  type: string;
  name?: string;
  data?: string;
  attribs?: Record<string, string>;
  children?: DomNode[];
}

export interface DomElement extends DomNode {
  name: string;
  attribs: Record<string, string>;
  children: DomNode[];
}

export function isDomElement(node: DomNode): node is DomElement {
  return (
    (node.type === 'tag' || node.type === 'script' || node.type === 'style') &&
    typeof node.name === 'string'
  );
}

export function getRootNode($: cheerio.CheerioAPI): DomNode | undefined {
  return $.root()[0] as unknown as DomNode | undefined;
}

export function getNodeText(node: DomNode | undefined): string {
  if (!node) return '';
  if (node.type === 'text') return node.data ?? '';
  if (node.type === 'comment' || !node.children || node.children.length === 0) return '';
  const parts: string[] = [];
  const stack: DomNode[] = [];
  for (let i = node.children.length - 1; i >= 0; i--) {
    stack.push(node.children[i]);
  }
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur.type === 'text') {
      if (cur.data) parts.push(cur.data);
    } else if (cur.type !== 'comment' && cur.children && cur.children.length > 0) {
      for (let i = cur.children.length - 1; i >= 0; i--) {
        stack.push(cur.children[i]);
      }
    }
  }
  return parts.join('');
}

export function hasClassToken(classAttr: string | undefined, token: string): boolean {
  if (!classAttr) return false;
  const len = classAttr.length;
  const tokLen = token.length;
  if (tokLen === 0 || len < tokLen) return false;
  let pos = 0;
  while (pos <= len - tokLen) {
    const idx = classAttr.indexOf(token, pos);
    if (idx === -1) return false;
    const beforeOk = idx === 0 || classAttr.charCodeAt(idx - 1) <= 32;
    const afterIdx = idx + tokLen;
    const afterOk = afterIdx === len || classAttr.charCodeAt(afterIdx) <= 32;
    if (beforeOk && afterOk) return true;
    pos = idx + 1;
  }
  return false;
}

function hasNonHttpSchemePrefix(href: string): boolean {
  const len = href.length;
  if (len < 2) return false;
  const first = href.charCodeAt(0);
  const isFirstLetter = (first >= 65 && first <= 90) || (first >= 97 && first <= 122);
  if (!isFirstLetter) return false;

  for (let i = 1; i < len; i++) {
    const c = href.charCodeAt(i);
    if (c === 58) {
      // ':'
      if (i === 4) {
        const s = href.slice(0, 4).toLowerCase();
        return s !== 'http';
      }
      if (i === 5) {
        const s = href.slice(0, 5).toLowerCase();
        return s !== 'https';
      }
      return true;
    }
    const isSchemeChar =
      (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) ||
      (c >= 48 && c <= 57) ||
      c === 43 ||
      c === 45 ||
      c === 46;
    if (!isSchemeChar) {
      return false;
    }
  }
  return false;
}

export function parseHttpUrl(href: string, baseUrl: string | URL): URL | null {
  const trimmed = href.trim();
  if (!trimmed || CONTROL_OR_WHITESPACE_RE.test(trimmed)) return null;
  if (hasNonHttpSchemePrefix(trimmed)) return null;
  try {
    const parsed = new URL(trimmed, baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function hostnameMatches(hostname: string, targetDomain: string): boolean {
  const host = hostname.toLowerCase();
  const target = targetDomain.toLowerCase();
  if (host === target) return true;
  const diff = host.length - target.length;
  return diff >= 1 && host.charCodeAt(diff - 1) === 46 && host.endsWith(target);
}

async function cancelBodySafely(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Ignore stream cancellation errors
  }
}

async function readResponseTextWithLimit(response: Response, maxBytes: number): Promise<string> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await cancelBodySafely(response);
      throw new Error(`Response too large (${declaredLength} bytes exceeds ${maxBytes} byte limit)`);
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let totalBytes = 0;
    let text = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error(`Response body exceeded ${maxBytes} byte limit`);
          }
          text += decoder.decode(value, { stream: true });
        }
      }
      text += decoder.decode();
      return text;
    } finally {
      reader.releaseLock();
    }
  }

  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error(`Response body exceeded ${maxBytes} byte limit`);
  }
  return text;
}

export async function fetchResource(
  url: string,
  options?: FetchOptions & { accept?: string; throwOnHttpError?: boolean },
): Promise<FetchResourceResult> {
  let currentUrl = normalizeUrl(url);
  const initialHost = new URL(currentUrl).hostname;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options?.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const throwOnHttpError = options?.throwOnHttpError ?? true;

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('timeoutMs must be a positive number');
  }

  const start = Date.now();
  const deadline = start + timeoutMs;

  for (let redirects = 0; ; redirects++) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new Error(`Request timed out after ${timeoutMs}ms`);
    }

    let response: Response;
    try {
      response = await fetchImpl(currentUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept:
            options?.accept ??
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(remainingMs),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError')
      ) {
        throw new Error(`Request timed out after ${timeoutMs}ms`);
      }
      throw error;
    }

    const location = response.headers.get('location');
    if (REDIRECT_STATUSES.has(response.status) && location) {
      await cancelBodySafely(response);
      if (redirects >= maxRedirects) {
        throw new Error(`Too many redirects (max ${maxRedirects})`);
      }

      const trimmedLocation = location.trim();
      if (!trimmedLocation || CONTROL_OR_WHITESPACE_RE.test(trimmedLocation)) {
        throw new Error('Invalid redirect Location header');
      }

      let resolvedLocation: URL;
      try {
        resolvedLocation = new URL(trimmedLocation, currentUrl);
      } catch {
        throw new Error(`Invalid redirect URL: "${trimmedLocation}"`);
      }

      const validatedNextUrl = normalizeUrl(resolvedLocation.href);
      const nextHost = new URL(validatedNextUrl).hostname;
      if (!isRestrictedRedirectHost(initialHost) && isRestrictedRedirectHost(nextHost)) {
        throw new Error(`Refusing redirect to restricted host: ${nextHost}`);
      }

      currentUrl = validatedNextUrl;
      continue;
    }

    let finalUrl = currentUrl;
    if (response.url) {
      const validatedResponseUrl = normalizeUrl(response.url);
      const responseHost = new URL(validatedResponseUrl).hostname;
      if (!isRestrictedRedirectHost(initialHost) && isRestrictedRedirectHost(responseHost)) {
        await cancelBodySafely(response);
        throw new Error(`Refusing redirect to restricted host: ${responseHost}`);
      }
      finalUrl = validatedResponseUrl;
    }

    if (!response.ok) {
      await cancelBodySafely(response);
      if (throwOnHttpError) {
        throw new Error(
          `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`,
        );
      }
      return {
        text: '',
        status: response.status,
        ok: false,
        headers: response.headers,
        loadTime: Date.now() - start,
        finalUrl,
      };
    }

    const text = await readResponseTextWithLimit(response, maxBytes);
    const loadTime = Date.now() - start;
    return {
      text,
      status: response.status,
      ok: true,
      headers: response.headers,
      loadTime,
      finalUrl,
    };
  }
}

export async function fetchPage(
  url: string,
  options?: FetchOptions,
): Promise<FetchPageResult> {
  const result = await fetchResource(url, { ...options, throwOnHttpError: true });
  return {
    html: result.text,
    status: result.status,
    headers: result.headers,
    loadTime: result.loadTime,
    finalUrl: result.finalUrl,
  };
}

export function parseHtml(html: string): cheerio.CheerioAPI {
  return cheerio.load(html);
}

function collectVisibleText(rootNodes: DomNode[], parts: string[]): void {
  const stack: DomNode[] = [];
  for (let i = rootNodes.length - 1; i >= 0; i--) {
    stack.push(rootNodes[i]);
  }
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.type === 'text') {
      if (node.data) parts.push(node.data);
      continue;
    }
    if (node.type === 'script' || node.type === 'style' || node.type === 'comment') {
      continue;
    }
    if (node.type === 'tag') {
      const tag = node.name;
      if (tag === 'script' || tag === 'style' || tag === 'noscript') {
        continue;
      }
    }
    const children = node.children;
    if (children && children.length > 0) {
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]);
      }
    }
  }
}

function findBodyNodes(root: DomNode): DomNode[] {
  const bodies: DomNode[] = [];
  const stack: DomNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.type === 'tag' && node.name === 'body') {
      bodies.push(node);
      continue;
    }
    if (node.type === 'script' || node.type === 'style' || node.type === 'comment') {
      continue;
    }
    const children = node.children;
    if (children && children.length > 0) {
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]);
      }
    }
  }
  return bodies;
}

export function extractVisibleText($: cheerio.CheerioAPI): string {
  const root = getRootNode($);
  if (!root) return '';
  const bodies = findBodyNodes(root);
  const parts: string[] = [];
  collectVisibleText(bodies.length > 0 ? bodies : [root], parts);
  return parts.join('');
}

export function formatOutput<TDetails>(
  result: AssessmentResult<TDetails>,
  format: OutputFormat = 'json',
): string {
  if (format !== 'json' && format !== 'pretty') {
    throw new Error(`Invalid output format "${String(format)}": expected "json" or "pretty"`);
  }

  if (format === 'json') {
    return JSON.stringify(result, null, 2);
  }

  const lines: string[] = [];
  lines.push(`\n${'═'.repeat(60)}`);
  lines.push(`  Assessment Report: ${result.url}`);
  lines.push(`${'═'.repeat(60)}\n`);
  lines.push(`  Score: ${result.score}/100 (Grade: ${result.grade})`);
  lines.push(`  Timestamp: ${result.timestamp}\n`);

  if (result.issues.length > 0) {
    lines.push(`  Issues Found (${result.issues.length}):`);
    lines.push(`  ${'─'.repeat(40)}`);
    for (const issue of result.issues) {
      const icon =
        issue.severity === 'critical' ? '🔴' : issue.severity === 'warning' ? '🟡' : '🔵';
      lines.push(`  ${icon} [${issue.category}] ${issue.message}`);
      lines.push(`     Impact: ${issue.impact}`);
    }
    lines.push('');
  }

  if (result.recommendations.length > 0) {
    lines.push(`  Recommendations:`);
    lines.push(`  ${'─'.repeat(40)}`);
    result.recommendations.forEach((rec, i) => {
      lines.push(`  ${i + 1}. ${rec}`);
    });
    lines.push('');
  }

  lines.push(`${'═'.repeat(60)}\n`);
  return lines.join('\n');
}

export function validateOutputPath(output?: string): void {
  if (output !== undefined && !output.trim()) {
    throw new Error('Output file path cannot be empty');
  }
}

export async function writeAssessmentOutput<TDetails>(
  result: AssessmentResult<TDetails>,
  options: { format: OutputFormat; output?: string },
): Promise<number> {
  validateOutputPath(options.output);
  const output = formatOutput(result, options.format);

  if (options.output !== undefined) {
    await writeFile(options.output, output, 'utf8');
    console.error(`Results written to ${options.output}`);
  } else {
    console.log(output);
  }

  return result.score >= 60 ? 0 : 1;
}

export { cheerio };
