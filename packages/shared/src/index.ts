import * as cheerio from 'cheerio';

export interface AssessmentResult {
  url: string;
  timestamp: string;
  score: number;
  grade: string;
  issues: Issue[];
  recommendations: string[];
  details: Record<string, unknown>;
}

export interface Issue {
  severity: 'critical' | 'warning' | 'info';
  category: string;
  message: string;
  impact: string;
}

export function calculateGrade(score: number): string {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

export function normalizeUrl(input: string): string {
  let url = input.trim();
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    url = 'https://' + url;
  }
  return url;
}

export function extractDomain(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname;
  } catch {
    return url.replace(/^https?:\/\//, '').split('/')[0];
  }
}

export async function fetchPage(url: string): Promise<{ html: string; status: number; headers: Headers; loadTime: number }> {
  const start = Date.now();
  
  // @ts-ignore - Bun-specific TLS options
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    redirect: 'follow',
    // @ts-ignore
    tls: { rejectUnauthorized: false },
  });
  const html = await response.text();
  const loadTime = Date.now() - start;
  return { html, status: response.status, headers: response.headers, loadTime };
}

export function parseHtml(html: string) {
  return cheerio.load(html);
}

export function formatOutput(result: AssessmentResult, format: 'json' | 'pretty' = 'json'): string {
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
      const icon = issue.severity === 'critical' ? '🔴' : issue.severity === 'warning' ? '🟡' : '🔵';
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

export { cheerio };
