import {
  AssessmentResult,
  Issue,
  normalizeUrl,
  extractDomain,
  fetchPage,
  parseHtml,
  calculateGrade,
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

export async function assessTechnicalSEO(inputUrl: string): Promise<AssessmentResult> {
  const url = normalizeUrl(inputUrl);
  const domain = extractDomain(url);
  const issues: Issue[] = [];
  const recommendations: string[] = [];
  let score = 100;

  const details: TechnicalSEODetails = {
    title: { present: false, length: 0, value: null },
    metaDescription: { present: false, length: 0, value: null },
    h1Tags: { count: 0, values: [] },
    canonicalUrl: null,
    robotsTxt: { present: false, url: `${url}/robots.txt`, issues: [] },
    sitemap: { present: false, url: '', entriesCount: 0 },
    ssl: { secure: url.startsWith('https'), protocol: url.startsWith('https') ? 'HTTPS' : 'HTTP' },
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
  try {
    const { html, loadTime } = await fetchPage(url);
    details.loadTime = loadTime;
    details.contentLength = html.length;
    $ = parseHtml(html);
  } catch (error) {
    issues.push({
      severity: 'critical',
      category: 'Accessibility',
      message: `Failed to fetch page: ${error}`,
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

  // Check title tag
  const title = $('title').first().text().trim();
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

  // Check meta description
  const metaDesc = $('meta[name="description"]').attr('content')?.trim() || '';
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

  // Check H1 tags
  const h1s = $('h1').map((_, el) => $(el).text().trim()).get();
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
  details.canonicalUrl = $('link[rel="canonical"]').attr('href') || null;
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

  // Check mobile viewport
  const viewport = $('meta[name="viewport"]').attr('content');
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

  // Check links
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    if (href.startsWith('http') && !href.includes(domain)) {
      details.externalLinks++;
    } else if (href.startsWith('/') || href.startsWith('#') || href.includes(domain)) {
      details.internalLinks++;
    }
  });

  // Check structured data
  const ldJsonScripts = $('script[type="application/ld+json"]');
  ldJsonScripts.each((_, el) => {
    try {
      const data = JSON.parse($(el).html() || '');
      const type = data['@type'] || (Array.isArray(data['@graph']) ? 'Graph' : 'Unknown');
      details.structuredData.types.push(type);
      details.structuredData.present = true;
    } catch {}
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
  $('meta[property^="og:"]').each((_, el) => {
    ogTags.push($(el).attr('property') || '');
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

  // Check robots.txt
  try {
    const robotsUrl = `https://${domain}/robots.txt`;
    const robotsResponse = await fetch(robotsUrl);
    if (robotsResponse.ok) {
      const robotsTxt = await robotsResponse.text();
      details.robotsTxt.present = true;
      details.robotsTxt.url = robotsUrl;
      
      if (robotsTxt.includes('Disallow: /')) {
        details.robotsTxt.issues.push('Blocking some paths');
      }
      if (robotsTxt.toLowerCase().includes('disallow: /') && !robotsTxt.includes('Allow:')) {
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
  } catch {}

  // Check sitemap
  try {
    const sitemapUrls = [
      `https://${domain}/sitemap.xml`,
      `https://${domain}/sitemap_index.xml`,
    ];
    
    for (const sitemapUrl of sitemapUrls) {
      try {
        const sitemapResponse = await fetch(sitemapUrl);
        if (sitemapResponse.ok) {
          const sitemapContent = await sitemapResponse.text();
          const urlCount = (sitemapContent.match(/<url>/g) || []).length;
          details.sitemap = { present: true, url: sitemapUrl, entriesCount: urlCount };
          break;
        }
      } catch {}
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
  } catch {}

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
    url,
    timestamp: new Date().toISOString(),
    score,
    grade: calculateGrade(score),
    issues,
    recommendations,
    details,
  };
}
