import {
  AssessmentResult,
  AssessorOptions,
  DomNode,
  Issue,
  normalizeUrl,
  extractDomain,
  fetchPage,
  fetchResource,
  parseHtml,
  parseHttpUrl,
  getRootNode,
  getNodeText,
  isDomElement,
  calculateGrade,
  formatErrorMessage,
} from '@hustlelaunch/assessor-shared';

export interface TechnicalSEODetails {
  title: { present: boolean; length: number; value: string | null };
  metaDescription: { present: boolean; length: number; value: string | null };
  h1Tags: { count: number; values: string[] };
  canonicalUrl: string | null;
  robotsTxt: { present: boolean; url: string; issues: string[] };
  sitemap: { present: boolean; url: string; entriesCount: number };
  ssl: { secure: boolean; protocol: string };
  mobileViewport: boolean;
  structuredData: { present: boolean; types: string[] };
  openGraph: { present: boolean; tags: string[] };
  loadTime: number;
  contentLength: number;
  internalLinks: number;
  externalLinks: number;
  images: { total: number; withAlt: number; withoutAlt: number };
}

const SITEMAP_ROOT_RE = /<(?:[\w-]+:)?(?:urlset|sitemapindex)\b/i;
const SITEMAP_ENTRY_RE = /<(?:[\w-]+:)?(?:url|sitemap)\b[^>]*>/gi;
const FLAG_IN_HEAD = 1 << 0;
const FLAG_IN_BODY = 1 << 1;
const FLAG_IN_SVG = 1 << 2;

function stripWww(hostname: string): string {
  const lower = hostname.toLowerCase();
  return lower.startsWith('www.') ? lower.slice(4) : lower;
}

function isSameOrSubdomain(host: string, target: string): boolean {
  if (host === target) return true;
  const diff = host.length - target.length;
  return diff >= 1 && host.charCodeAt(diff - 1) === 46 && host.endsWith(target);
}

function hasRelToken(relAttr: string, token: string): boolean {
  const lower = relAttr.toLowerCase();
  const len = lower.length;
  const tokLen = token.length;
  let pos = 0;
  while (pos <= len - tokLen) {
    const idx = lower.indexOf(token, pos);
    if (idx === -1) return false;
    const beforeOk = idx === 0 || lower.charCodeAt(idx - 1) <= 32;
    const afterIdx = idx + tokLen;
    const afterOk = afterIdx === len || lower.charCodeAt(afterIdx) <= 32;
    if (beforeOk && afterOk) return true;
    pos = idx + 1;
  }
  return false;
}

function parseXmlSitemap(content: string): { valid: boolean; entriesCount: number } {
  SITEMAP_ENTRY_RE.lastIndex = 0;
  let entriesCount = 0;
  while (SITEMAP_ENTRY_RE.exec(content) !== null) {
    entriesCount++;
  }
  if (entriesCount > 0) {
    return { valid: true, entriesCount };
  }
  return { valid: SITEMAP_ROOT_RE.test(content), entriesCount: 0 };
}

function extractJsonLdTypes(data: unknown): string[] {
  const types: string[] = [];

  const collect = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) collect(item);
      return;
    }

    const record = node as Record<string, unknown>;
    const rawType = record['@type'];
    if (typeof rawType === 'string' && rawType.trim()) {
      types.push(rawType.trim());
    } else if (Array.isArray(rawType)) {
      for (const entry of rawType) {
        if (typeof entry === 'string' && entry.trim()) {
          types.push(entry.trim());
        }
      }
    } else if (Array.isArray(record['@graph'])) {
      types.push('Graph');
    }
  };

  collect(data);
  if (types.length === 0 && data && typeof data === 'object') {
    types.push('Unknown');
  }
  return types;
}

function scanTechnicalSeoDom(
  root: DomNode | undefined,
  baseUrl: URL,
  normalizedFinalHost: string,
  details: TechnicalSEODetails,
): { title: string; metaDesc: string; viewport: string; h1s: string[]; ogTags: string[] } {
  let foundTitle = false;
  let title = '';
  let foundFallbackTitle = false;
  let fallbackTitle = '';
  let foundMetaDesc = false;
  let metaDesc = '';
  let foundViewport = false;
  let viewport = '';
  let foundCanonical = false;
  const h1s: string[] = [];
  const ogTags: string[] = [];

  if (!root) {
    return { title, metaDesc, viewport, h1s, ogTags };
  }

  const nodeStack: DomNode[] = [root];
  const flagStack: number[] = [0];

  while (nodeStack.length > 0) {
    const node = nodeStack.pop()!;
    const flags = flagStack.pop()!;

    if (node.type === 'text' || node.type === 'comment') {
      continue;
    }

    if (!isDomElement(node)) {
      const children = node.children;
      if (children && children.length > 0) {
        for (let i = children.length - 1; i >= 0; i--) {
          nodeStack.push(children[i]);
          flagStack.push(flags);
        }
      }
      continue;
    }

    const tag = node.name;
    const attribs = node.attribs;

    switch (tag) {
      case 'title': {
        if (!foundTitle && (flags & FLAG_IN_HEAD) !== 0) {
          foundTitle = true;
          title = getNodeText(node).trim();
        } else if (
          !foundTitle &&
          !foundFallbackTitle &&
          (flags & (FLAG_IN_BODY | FLAG_IN_SVG)) === 0
        ) {
          foundFallbackTitle = true;
          fallbackTitle = getNodeText(node).trim();
        }
        break;
      }
      case 'meta': {
        if (attribs.name !== undefined) {
          const nameLower = attribs.name.trim().toLowerCase();
          if (!foundMetaDesc && nameLower === 'description') {
            foundMetaDesc = true;
            metaDesc = (attribs.content || '').trim();
          } else if (!foundViewport && nameLower === 'viewport') {
            foundViewport = true;
            viewport = (attribs.content || '').trim();
          }
        }
        if (attribs.property !== undefined) {
          const prop = attribs.property.trim();
          if (
            prop.length >= 3 &&
            (prop.charCodeAt(0) === 111 || prop.charCodeAt(0) === 79) &&
            (prop.charCodeAt(1) === 103 || prop.charCodeAt(1) === 71) &&
            prop.charCodeAt(2) === 58
          ) {
            ogTags.push(prop);
          }
        }
        break;
      }
      case 'h1': {
        const text = getNodeText(node).trim();
        if (text) h1s.push(text);
        break;
      }
      case 'link': {
        if (!foundCanonical && attribs.rel !== undefined && hasRelToken(attribs.rel, 'canonical')) {
          foundCanonical = true;
          const href = (attribs.href || '').trim();
          details.canonicalUrl = href || null;
        }
        break;
      }
      case 'img': {
        details.images.total++;
        const alt = attribs.alt;
        if (alt && alt.trim()) {
          details.images.withAlt++;
        } else {
          details.images.withoutAlt++;
        }
        break;
      }
      case 'a': {
        if (attribs.href !== undefined) {
          const href = attribs.href.trim();
          if (href) {
            if (href.startsWith('#')) {
              details.internalLinks++;
            } else {
              const parsedLink = parseHttpUrl(href, baseUrl);
              if (parsedLink) {
                const linkHost = stripWww(parsedLink.hostname);
                if (isSameOrSubdomain(linkHost, normalizedFinalHost)) {
                  details.internalLinks++;
                } else {
                  details.externalLinks++;
                }
              }
            }
          }
        }
        break;
      }
      case 'script': {
        if (attribs.type !== undefined) {
          const typeAttr = attribs.type.split(';', 1)[0].trim().toLowerCase();
          if (typeAttr === 'application/ld+json') {
            try {
              const data: unknown = JSON.parse(getNodeText(node));
              if (data && typeof data === 'object') {
                const types = extractJsonLdTypes(data);
                if (types.length > 0) {
                  details.structuredData.types.push(...types);
                  details.structuredData.present = true;
                }
              }
            } catch {
              // Ignore malformed JSON-LD blocks
            }
          }
        }
        break;
      }
    }

    const children = node.children;
    if (children && children.length > 0 && tag !== 'script' && tag !== 'style') {
      let childFlags = flags;
      if (tag === 'head') childFlags |= FLAG_IN_HEAD;
      if (tag === 'body') childFlags |= FLAG_IN_BODY;
      if (tag === 'svg') childFlags |= FLAG_IN_SVG;
      for (let i = children.length - 1; i >= 0; i--) {
        nodeStack.push(children[i]);
        flagStack.push(childFlags);
      }
    }
  }

  return { title: foundTitle ? title : fallbackTitle, metaDesc, viewport, h1s, ogTags };
}

export async function assessTechnicalSEO(
  inputUrl: string,
  options?: AssessorOptions,
): Promise<AssessmentResult<TechnicalSEODetails>> {
  const url = normalizeUrl(inputUrl);
  const issues: Issue[] = [];
  const recommendations: string[] = [];
  let score = 100;

  const initialRobotsUrl = new URL('/robots.txt', url).href;
  const details: TechnicalSEODetails = {
    title: { present: false, length: 0, value: null },
    metaDescription: { present: false, length: 0, value: null },
    h1Tags: { count: 0, values: [] },
    canonicalUrl: null,
    robotsTxt: { present: false, url: initialRobotsUrl, issues: [] },
    sitemap: { present: false, url: '', entriesCount: 0 },
    ssl: {
      secure: url.startsWith('https://'),
      protocol: url.startsWith('https://') ? 'HTTPS' : 'HTTP',
    },
    mobileViewport: false,
    structuredData: { present: false, types: [] },
    openGraph: { present: false, tags: [] },
    loadTime: 0,
    contentLength: 0,
    internalLinks: 0,
    externalLinks: 0,
    images: { total: 0, withAlt: 0, withoutAlt: 0 },
  };

  // Fetch main page
  let html: string;
  let finalUrl = url;
  try {
    const page = await fetchPage(url, options);
    html = page.html;
    finalUrl = page.finalUrl;
    details.loadTime = page.loadTime;
    details.contentLength = html.length;
    details.ssl = {
      secure: finalUrl.startsWith('https://'),
      protocol: finalUrl.startsWith('https://') ? 'HTTPS' : 'HTTP',
    };
    details.robotsTxt.url = new URL('/robots.txt', finalUrl).href;
  } catch (error) {
    issues.push({
      severity: 'critical',
      category: 'Accessibility',
      message: `Failed to fetch page: ${formatErrorMessage(error)}`,
      impact: 'Site may be down or blocking crawlers',
    });
    return {
      url,
      timestamp: new Date().toISOString(),
      score: 0,
      grade: 'F',
      issues,
      recommendations: ['Ensure your website is accessible and responds to requests'],
      details,
    };
  }

  // Kick off optional robots.txt and primary sitemap.xml fetches concurrently while parsing HTML
  const baseUrl = new URL(finalUrl);
  const robotsUrl = details.robotsTxt.url;
  const primarySitemapUrl = new URL('/sitemap.xml', baseUrl).href;
  const fallbackSitemapUrl = new URL('/sitemap_index.xml', baseUrl).href;

  const robotsPromise = fetchResource(robotsUrl, {
    ...options,
    accept: 'text/plain,*/*;q=0.8',
    throwOnHttpError: false,
  }).catch(() => null);

  const primarySitemapPromise = fetchResource(primarySitemapUrl, {
    ...options,
    accept: 'application/xml,text/xml,*/*;q=0.8',
    throwOnHttpError: false,
  }).catch(() => null);

  const $ = parseHtml(html);
  const normalizedFinalHost = stripWww(extractDomain(finalUrl));

  // Single-pass DOM scan for title, meta description, H1s, canonical, viewport, images, links, JSON-LD, OG
  const { title, metaDesc, viewport, h1s, ogTags } = scanTechnicalSeoDom(
    getRootNode($),
    baseUrl,
    normalizedFinalHost,
    details,
  );

  // Check SSL/HTTPS
  if (!details.ssl.secure) {
    score -= 15;
    issues.push({
      severity: 'critical',
      category: 'Security',
      message: 'Site not using HTTPS',
      impact: 'Security risk and negative SEO signal',
    });
    recommendations.push('Install SSL certificate and redirect HTTP to HTTPS');
  }

  // Check title tag (prefer <head><title>, avoiding inline <svg><title>)
  details.title = {
    present: !!title,
    length: title.length,
    value: title || null,
  };

  if (!title) {
    score -= 10;
    issues.push({
      severity: 'critical',
      category: 'Meta Tags',
      message: 'Missing title tag',
      impact: 'Search engines cannot properly index the page',
    });
    recommendations.push('Add a unique, descriptive title tag (50-60 characters)');
  } else if (title.length < 30) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Meta Tags',
      message: `Title tag too short (${title.length} chars)`,
      impact: 'Missing opportunity to include relevant keywords',
    });
    recommendations.push('Expand title to 50-60 characters with target keywords');
  } else if (title.length > 60) {
    score -= 3;
    issues.push({
      severity: 'warning',
      category: 'Meta Tags',
      message: `Title tag too long (${title.length} chars)`,
      impact: 'Title may be truncated in search results',
    });
    recommendations.push('Shorten title to under 60 characters');
  }

  // Check meta description (case-insensitive name attribute)
  details.metaDescription = {
    present: !!metaDesc,
    length: metaDesc.length,
    value: metaDesc || null,
  };

  if (!metaDesc) {
    score -= 10;
    issues.push({
      severity: 'critical',
      category: 'Meta Tags',
      message: 'Missing meta description',
      impact: 'Search engines may generate less appealing snippets',
    });
    recommendations.push('Add a compelling meta description (150-160 characters)');
  } else if (metaDesc.length < 120) {
    score -= 3;
    issues.push({
      severity: 'warning',
      category: 'Meta Tags',
      message: `Meta description too short (${metaDesc.length} chars)`,
      impact: 'Not utilizing full snippet space in search results',
    });
    recommendations.push('Expand meta description to 150-160 characters');
  } else if (metaDesc.length > 160) {
    score -= 2;
    issues.push({
      severity: 'info',
      category: 'Meta Tags',
      message: `Meta description may be truncated (${metaDesc.length} chars)`,
      impact: 'Description may be cut off in search results',
    });
  }

  // Check H1 tags (ignore empty whitespace-only H1 elements)
  details.h1Tags = { count: h1s.length, values: h1s };

  if (h1s.length === 0) {
    score -= 8;
    issues.push({
      severity: 'critical',
      category: 'Content Structure',
      message: 'Missing H1 tag',
      impact: 'Search engines use H1 to understand page topic',
    });
    recommendations.push('Add a single H1 tag with the main page topic');
  } else if (h1s.length > 1) {
    score -= 3;
    issues.push({
      severity: 'warning',
      category: 'Content Structure',
      message: `Multiple H1 tags found (${h1s.length})`,
      impact: 'Can confuse search engines about primary topic',
    });
    recommendations.push('Use only one H1 tag per page');
  }

  // Check canonical URL
  if (!details.canonicalUrl) {
    score -= 3;
    issues.push({
      severity: 'warning',
      category: 'Canonicalization',
      message: 'Missing canonical URL',
      impact: 'May cause duplicate content issues',
    });
    recommendations.push('Add canonical URL to specify preferred page version');
  }

  // Check mobile viewport (case-insensitive name, requires non-empty content)
  details.mobileViewport = !!viewport;
  if (!viewport) {
    score -= 10;
    issues.push({
      severity: 'critical',
      category: 'Mobile',
      message: 'Missing viewport meta tag',
      impact: 'Page may not display correctly on mobile devices',
    });
    recommendations.push('Add viewport meta tag for mobile responsiveness');
  }

  // Check images
  if (details.images.withoutAlt > 0) {
    const ratio = details.images.withoutAlt / details.images.total;
    const penalty = Math.min(10, Math.floor(ratio * 15));
    score -= penalty;
    issues.push({
      severity: ratio > 0.5 ? 'critical' : 'warning',
      category: 'Accessibility',
      message: `${details.images.withoutAlt} of ${details.images.total} images missing alt text`,
      impact: 'Hurts accessibility and image SEO',
    });
    recommendations.push('Add descriptive alt text to all images');
  }

  // Check structured data
  if (!details.structuredData.present) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Structured Data',
      message: 'No structured data (JSON-LD) found',
      impact: 'Missing rich snippets opportunity in search results',
    });
    recommendations.push('Add structured data (JSON-LD) for rich search results');
  }

  // Check Open Graph
  details.openGraph = { present: ogTags.length > 0, tags: ogTags };

  if (ogTags.length === 0) {
    score -= 3;
    issues.push({
      severity: 'info',
      category: 'Social',
      message: 'Missing Open Graph tags',
      impact: 'Social shares may not display correctly',
    });
    recommendations.push('Add Open Graph meta tags for social sharing');
  }

  // Await robots.txt started earlier
  const robotsResponse = await robotsPromise;
  if (robotsResponse) {
    if (robotsResponse.ok) {
      const robotsTxt = robotsResponse.text;
      details.robotsTxt.present = true;
      details.robotsTxt.url = robotsResponse.finalUrl;

      const hasDisallow = /^\s*disallow:\s*\//im.test(robotsTxt);
      const hasAllow = /^\s*allow:\s*\S/im.test(robotsTxt);
      if (hasDisallow) {
        details.robotsTxt.issues.push('Blocking some paths');
      }
      if (hasDisallow && !hasAllow) {
        issues.push({
          severity: 'info',
          category: 'Crawlability',
          message: 'robots.txt has disallow rules',
          impact: 'Some content may not be indexed',
        });
      }
    } else {
      issues.push({
        severity: 'info',
        category: 'Crawlability',
        message: 'No robots.txt found',
        impact: 'Cannot provide crawl directives to search engines',
      });
      recommendations.push('Create a robots.txt file with sitemap reference');
    }
  }

  // Await primary /sitemap.xml started earlier; fall back to /sitemap_index.xml only if needed
  const primarySitemapResponse = await primarySitemapPromise;
  if (primarySitemapResponse?.ok) {
    const parsedSitemap = parseXmlSitemap(primarySitemapResponse.text);
    if (parsedSitemap.valid) {
      details.sitemap = {
        present: true,
        url: primarySitemapResponse.finalUrl,
        entriesCount: parsedSitemap.entriesCount,
      };
    }
  }

  if (!details.sitemap.present) {
    try {
      const fallbackResponse = await fetchResource(fallbackSitemapUrl, {
        ...options,
        accept: 'application/xml,text/xml,*/*;q=0.8',
        throwOnHttpError: false,
      });
      if (fallbackResponse.ok) {
        const parsedSitemap = parseXmlSitemap(fallbackResponse.text);
        if (parsedSitemap.valid) {
          details.sitemap = {
            present: true,
            url: fallbackResponse.finalUrl,
            entriesCount: parsedSitemap.entriesCount,
          };
        }
      }
    } catch {
      // Optional sitemap probe errors are non-fatal
    }
  }

  if (!details.sitemap.present) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Crawlability',
      message: 'No sitemap.xml found',
      impact: 'Search engines may miss some pages',
    });
    recommendations.push('Create and submit XML sitemap to search engines');
  }

  // Check page load time
  if (details.loadTime > 3000) {
    score -= 10;
    issues.push({
      severity: 'critical',
      category: 'Performance',
      message: `Slow page load time (${(details.loadTime / 1000).toFixed(2)}s)`,
      impact: 'Poor user experience and negative SEO signal',
    });
    recommendations.push('Optimize page speed - aim for under 3 seconds');
  } else if (details.loadTime > 2000) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Performance',
      message: `Page load time could be improved (${(details.loadTime / 1000).toFixed(2)}s)`,
      impact: 'May affect user experience',
    });
    recommendations.push('Consider optimizing for faster load times');
  }

  // Ensure score is within bounds
  score = Math.max(0, Math.min(100, score));

  return {
    url: finalUrl,
    timestamp: new Date().toISOString(),
    score,
    grade: calculateGrade(score),
    issues,
    recommendations,
    details,
  };
}
