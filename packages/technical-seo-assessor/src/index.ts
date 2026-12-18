import {
  AssessmentResult,
  AssessorOptions,
  Issue,
  normalizeUrl,
  extractDomain,
  fetchPage,
  fetchResource,
  parseHtml,
  parseHttpUrl,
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

function stripWww(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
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
  let $: ReturnType<typeof parseHtml>;
  let finalUrl = url;
  try {
    const page = await fetchPage(url, options);
    finalUrl = page.finalUrl;
    details.loadTime = page.loadTime;
    details.contentLength = page.html.length;
    details.ssl = {
      secure: finalUrl.startsWith('https://'),
      protocol: finalUrl.startsWith('https://') ? 'HTTPS' : 'HTTP',
    };
    details.robotsTxt.url = new URL('/robots.txt', finalUrl).href;
    $ = parseHtml(page.html);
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

  const normalizedFinalHost = stripWww(extractDomain(finalUrl));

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
  const title = $('head title').first().text().trim();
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
  const metaDescEl = $('meta[name]')
    .toArray()
    .find((el) => ($(el).attr('name') || '').trim().toLowerCase() === 'description');
  const metaDesc = metaDescEl ? ($(metaDescEl).attr('content') || '').trim() : '';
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
  const h1s = $('h1')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);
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

  // Check canonical URL (case-insensitive & multi-token rel support)
  const canonicalEl = $('link[rel]')
    .toArray()
    .find((el) =>
      ($(el).attr('rel') || '')
        .toLowerCase()
        .split(/\s+/)
        .includes('canonical'),
    );
  const canonicalHref = canonicalEl ? ($(canonicalEl).attr('href') || '').trim() : '';
  details.canonicalUrl = canonicalHref || null;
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
  const viewportEl = $('meta[name]')
    .toArray()
    .find((el) => ($(el).attr('name') || '').trim().toLowerCase() === 'viewport');
  const viewport = viewportEl ? ($(viewportEl).attr('content') || '').trim() : '';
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
  $('img').each((_, el) => {
    details.images.total++;
    const alt = $(el).attr('alt');
    if (alt && alt.trim()) {
      details.images.withAlt++;
    } else {
      details.images.withoutAlt++;
    }
  });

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

  // Check links (HTTP/HTTPS only; compare normalized hostnames)
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href) return;
    if (href.startsWith('#')) {
      details.internalLinks++;
      return;
    }
    const parsedLink = parseHttpUrl(href, finalUrl);
    if (!parsedLink) return;
    const linkHost = stripWww(parsedLink.hostname);
    if (linkHost === normalizedFinalHost || linkHost.endsWith(`.${normalizedFinalHost}`)) {
      details.internalLinks++;
    } else {
      details.externalLinks++;
    }
  });

  // Check structured data (case-insensitive MIME type, handles parameters & arrays)
  $('script[type]').each((_, el) => {
    const typeAttr = ($(el).attr('type') || '').split(';', 1)[0].trim().toLowerCase();
    if (typeAttr !== 'application/ld+json') return;
    try {
      const data: unknown = JSON.parse($(el).html() || '');
      if (!data || typeof data !== 'object') return;
      const types = extractJsonLdTypes(data);
      if (types.length > 0) {
        details.structuredData.types.push(...types);
        details.structuredData.present = true;
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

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
  const ogTags: string[] = [];
  $('meta[property]').each((_, el) => {
    const prop = ($(el).attr('property') || '').trim();
    if (prop.toLowerCase().startsWith('og:')) {
      ogTags.push(prop);
    }
  });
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

  // Check robots.txt via shared bounded fetcher
  const robotsUrl = new URL('/robots.txt', finalUrl).href;
  details.robotsTxt.url = robotsUrl;
  try {
    const robotsResponse = await fetchResource(robotsUrl, {
      ...options,
      accept: 'text/plain,*/*;q=0.8',
      throwOnHttpError: false,
    });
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
  } catch {
    // Network/timeout errors on optional robots.txt probe are non-fatal
  }

  // Check sitemap via shared bounded fetcher
  const sitemapUrls = [
    new URL('/sitemap.xml', finalUrl).href,
    new URL('/sitemap_index.xml', finalUrl).href,
  ];

  for (const sitemapUrl of sitemapUrls) {
    try {
      const sitemapResponse = await fetchResource(sitemapUrl, {
        ...options,
        accept: 'application/xml,text/xml,*/*;q=0.8',
        throwOnHttpError: false,
      });
      if (sitemapResponse.ok) {
        const sitemapContent = sitemapResponse.text;
        const isXmlSitemap = /<(?:[\w-]+:)?(?:urlset|sitemapindex|url|sitemap)\b/i.test(
          sitemapContent,
        );
        if (isXmlSitemap) {
          const entryMatches = sitemapContent.match(/<(?:[\w-]+:)?(?:url|sitemap)\b[^>]*>/gi);
          details.sitemap = {
            present: true,
            url: sitemapResponse.finalUrl,
            entriesCount: entryMatches ? entryMatches.length : 0,
          };
          break;
        }
      }
    } catch {
      // Try next candidate sitemap URL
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
