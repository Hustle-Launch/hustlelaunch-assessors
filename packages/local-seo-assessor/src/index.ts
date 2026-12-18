import {
  AssessmentResult,
  AssessorOptions,
  Issue,
  normalizeUrl,
  fetchPage,
  parseHtml,
  parseHttpUrl,
  hostnameMatches,
  extractVisibleText,
  calculateGrade,
  formatErrorMessage,
} from '@hustlelaunch/assessor-shared';

export interface LocalSEODetails {
  businessName: string | null;
  address: { found: boolean; value: string | null };
  phone: { found: boolean; values: string[] };
  localKeywords: { found: string[]; density: number };
  napConsistency: { score: number; issues: string[] };
  schemaLocalBusiness: boolean;
  googleMapsEmbed: boolean;
  localLandingPages: string[];
  reviewPlatformLinks: string[];
  serviceAreas: string[];
  hoursOfOperation: boolean;
  contactPage: boolean;
}

export interface LocalSEOOptions extends AssessorOptions {
  businessName?: string;
}

const LOCAL_KEYWORDS = [
  'local',
  'near me',
  'nearby',
  'area',
  'region',
  'city',
  'town',
  'county',
  'neighborhood',
  'community',
  'serving',
  'service area',
  'location',
];

const PHONE_REGEX = /(?<!\d)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}(?!\d)/g;

// Bounded, non-overlapping US street address pattern (linear worst-case matching).
const ADDRESS_REGEX =
  /\b\d{1,5}\s+[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+){0,4}\s+(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|court|ct|place|pl|parkway|pkwy)\.?[\t ]*(?:,[\t ]{0,3}|[\t ]{1,3})[A-Za-z][A-Za-z.'-]{0,24}(?:[\t ]+[A-Za-z.'-]{1,24}){0,2}[\t ]*,?[\t ]{1,3}([A-Za-z]{2})[\t ]{1,3}\d{5}(?:-\d{4})?\b/gi;

const HOURS_PATTERNS = [
  /\b(?:business|opening|store|office)\s+hours\b/i,
  /\bhours\s*:/i,
  /\bopen\s+(?:daily|24\b|\d|mon|tue|wed|thu|fri|sat|sun)/i,
  /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon\s*[-–]\s*fri)\b/i,
  /\b(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?)\b/i,
];

function findPhysicalAddress(text: string): string | null {
  ADDRESS_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ADDRESS_REGEX.exec(text)) !== null) {
    const state = match[1];
    // Require uppercase 2-letter US state abbreviation to avoid matching lowercase words like "in"/"or".
    if (state === state.toUpperCase()) {
      return match[0].trim();
    }
  }
  return null;
}

function isGoogleReviewUrl(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  if (
    hostnameMatches(host, 'g.page') ||
    hostnameMatches(host, 'business.google.com') ||
    hostnameMatches(host, 'maps.google.com') ||
    hostnameMatches(host, 'maps.app.goo.gl')
  ) {
    return true;
  }
  return hostnameMatches(host, 'google.com') && parsed.pathname.toLowerCase().startsWith('/maps');
}

export async function assessLocalSEO(
  inputUrl: string,
  options?: LocalSEOOptions,
): Promise<AssessmentResult<LocalSEODetails>> {
  const url = normalizeUrl(inputUrl);
  const issues: Issue[] = [];
  const recommendations: string[] = [];
  let score = 100;

  const details: LocalSEODetails = {
    businessName: options?.businessName?.trim() || null,
    address: { found: false, value: null },
    phone: { found: false, values: [] },
    localKeywords: { found: [], density: 0 },
    napConsistency: { score: 100, issues: [] },
    schemaLocalBusiness: false,
    googleMapsEmbed: false,
    localLandingPages: [],
    reviewPlatformLinks: [],
    serviceAreas: [],
    hoursOfOperation: false,
    contactPage: false,
  };

  // Fetch main page
  let $: ReturnType<typeof parseHtml>;
  let html: string;
  let finalUrl = url;
  try {
    const result = await fetchPage(url, options);
    html = result.html;
    finalUrl = result.finalUrl;
    $ = parseHtml(html);
  } catch (error) {
    issues.push({
      severity: 'critical',
      category: 'Accessibility',
      message: `Failed to fetch page: ${formatErrorMessage(error)}`,
      impact: 'Cannot assess local SEO',
    });
    return {
      url,
      timestamp: new Date().toISOString(),
      score: 0,
      grade: 'F',
      issues,
      recommendations: ['Ensure your website is accessible'],
      details,
    };
  }

  const ldJsonScripts = $('script[type]').filter((_, el) => {
    const typeAttr = ($(el).attr('type') || '').split(';', 1)[0].trim().toLowerCase();
    return typeAttr === 'application/ld+json';
  });

  // Try to detect business name if not provided
  if (!details.businessName) {
    const ogSiteName = $('meta[property="og:site_name"]').attr('content')?.trim();
    const schemaName = ldJsonScripts.text().match(/"name"\s*:\s*"([^"]+)"/)?.[1]?.trim();
    const headTitle = $('head title').first().text().split('|')[0]?.trim();
    details.businessName = ogSiteName || schemaName || headTitle || null;
  }

  // Extract visible page text (excluding script/style/noscript)
  const pageText = extractVisibleText($);

  // Check for phone numbers
  const phones = pageText.match(PHONE_REGEX) || [];
  const uniquePhones = [...new Set(phones.map((p) => p.trim()))];
  details.phone = { found: uniquePhones.length > 0, values: uniquePhones };

  if (!details.phone.found) {
    score -= 15;
    issues.push({
      severity: 'critical',
      category: 'NAP',
      message: 'No phone number found on page',
      impact: 'Customers cannot contact you easily',
    });
    recommendations.push('Add a visible phone number to your website');
  }

  // Check for addresses
  const matchedAddress = findPhysicalAddress(pageText);
  if (matchedAddress) {
    details.address = { found: true, value: matchedAddress };
  } else {
    // Try to find address in structured data
    const addressMatch = ldJsonScripts.text().match(/"streetAddress"\s*:\s*"([^"]+)"/)
      ?? html.match(/"streetAddress"\s*:\s*"([^"]+)"/);
    if (addressMatch) {
      details.address = { found: true, value: addressMatch[1] };
    }
  }

  if (!details.address.found) {
    score -= 15;
    issues.push({
      severity: 'critical',
      category: 'NAP',
      message: 'No physical address found',
      impact: 'Hurts local search visibility and trust',
    });
    recommendations.push('Display your business address prominently');
  }

  // Check for LocalBusiness schema
  ldJsonScripts.each((_, el) => {
    const content = $(el).html() || '';
    if (
      content.includes('LocalBusiness') ||
      content.includes('Organization') ||
      content.includes('Store')
    ) {
      details.schemaLocalBusiness = true;
    }
    if (content.includes('openingHours') || content.includes('OpeningHoursSpecification')) {
      details.hoursOfOperation = true;
    }
  });

  if (!details.schemaLocalBusiness) {
    score -= 10;
    issues.push({
      severity: 'warning',
      category: 'Structured Data',
      message: 'No LocalBusiness schema markup found',
      impact: 'Missing rich local search features',
    });
    recommendations.push('Add LocalBusiness structured data with NAP, hours, and services');
  }

  // Check for Google Maps embed
  details.googleMapsEmbed =
    html.includes('google.com/maps') ||
    html.includes('maps.google.com') ||
    $('iframe[src*="maps"]').length > 0;

  if (!details.googleMapsEmbed) {
    score -= 5;
    issues.push({
      severity: 'info',
      category: 'Local Signals',
      message: 'No Google Maps embed found',
      impact: 'Missing visual location reference for visitors',
    });
    recommendations.push('Add an embedded Google Map showing your location');
  }

  // Check for local keywords
  const lowerText = pageText.toLowerCase();
  const foundKeywords = LOCAL_KEYWORDS.filter((kw) => lowerText.includes(kw));
  details.localKeywords = {
    found: foundKeywords,
    density: foundKeywords.length / LOCAL_KEYWORDS.length,
  };

  if (foundKeywords.length < 3) {
    score -= 8;
    issues.push({
      severity: 'warning',
      category: 'Content',
      message: 'Few local keywords in content',
      impact: 'May not rank well for local searches',
    });
    recommendations.push('Include city/region names and "near me" variations in content');
  }

  // Check for review platform links (parsed HTTP/HTTPS hostnames only)
  const reviewDomains = [
    { name: 'Yelp', domain: 'yelp.com' },
    { name: 'Facebook', domain: 'facebook.com' },
    { name: 'TripAdvisor', domain: 'tripadvisor.com' },
    { name: 'BBB', domain: 'bbb.org' },
    { name: 'Trustpilot', domain: 'trustpilot.com' },
  ];

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const parsed = parseHttpUrl(href, finalUrl);
    if (!parsed) return;

    if (isGoogleReviewUrl(parsed)) {
      if (!details.reviewPlatformLinks.includes('Google')) {
        details.reviewPlatformLinks.push('Google');
      }
    }

    for (const platform of reviewDomains) {
      if (hostnameMatches(parsed.hostname, platform.domain)) {
        if (!details.reviewPlatformLinks.includes(platform.name)) {
          details.reviewPlatformLinks.push(platform.name);
        }
      }
    }
  });

  if (details.reviewPlatformLinks.length === 0) {
    score -= 10;
    issues.push({
      severity: 'warning',
      category: 'Reviews',
      message: 'No links to review platforms found',
      impact: 'Missing social proof and review signals',
    });
    recommendations.push('Link to your Google Business Profile and other review platforms');
  }

  // Check for contact page (standard case-insensitive href & anchor text check)
  details.contactPage = $('a')
    .toArray()
    .some((el) => {
      const href = ($(el).attr('href') || '').toLowerCase();
      const text = $(el).text().toLowerCase();
      return href.includes('contact') || text.includes('contact');
    });

  if (!details.contactPage) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'User Experience',
      message: 'No visible contact page link',
      impact: 'Customers may struggle to reach you',
    });
    recommendations.push('Add a clear "Contact" link in navigation');
  }

  // Check hours of operation
  if (!details.hoursOfOperation) {
    details.hoursOfOperation = HOURS_PATTERNS.some((pattern) => pattern.test(pageText));
  }

  if (!details.hoursOfOperation) {
    score -= 5;
    issues.push({
      severity: 'info',
      category: 'Local Info',
      message: 'Business hours not clearly displayed',
      impact: "Customers may not know when you're open",
    });
    recommendations.push('Display business hours prominently, ideally in schema markup');
  }

  // NAP completeness check (single-page presence of name, address, and phone)
  if (details.businessName && details.address.found && details.phone.found) {
    details.napConsistency.score = 100;
  } else {
    const missing: string[] = [];
    if (!details.businessName) missing.push('name');
    if (!details.address.found) missing.push('address');
    if (!details.phone.found) missing.push('phone');
    details.napConsistency.issues = missing.map((m) => `Missing ${m}`);
    details.napConsistency.score = Math.round(((3 - missing.length) / 3) * 100);
  }

  // Check for service areas
  const serviceAreaPatterns = ['service area', 'serving', 'we serve', 'locations'];
  serviceAreaPatterns.forEach((pattern) => {
    if (lowerText.includes(pattern)) {
      details.serviceAreas.push(pattern);
    }
  });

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
