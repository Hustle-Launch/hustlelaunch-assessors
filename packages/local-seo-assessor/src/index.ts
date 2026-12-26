import {
  AssessmentResult,
  AssessorOptions,
  DomNode,
  Issue,
  normalizeUrl,
  fetchPage,
  parseHtml,
  parseHttpUrl,
  hostnameMatches,
  getRootNode,
  getNodeText,
  isDomElement,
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

const SERVICE_AREA_PATTERNS = ['service area', 'serving', 'we serve', 'locations'];
const REVIEW_DOMAIN_MAP = new Map<string, string>([
  ['yelp.com', 'Yelp'],
  ['facebook.com', 'Facebook'],
  ['tripadvisor.com', 'TripAdvisor'],
  ['bbb.org', 'BBB'],
  ['trustpilot.com', 'Trustpilot'],
]);

const SCHEMA_NAME_RE = /"name"\s*:\s*"([^"]+)"/;
const STREET_ADDRESS_RE = /"streetAddress"\s*:\s*"([^"]+)"/;
const CONTACT_RE = /contact/i;

const FLAG_IN_HEAD = 1 << 0;
const FLAG_IN_BODY = 1 << 1;
const FLAG_IN_HIDDEN = 1 << 2;
const FLAG_IN_SVG = 1 << 3;

function matchReviewDomain(hostname: string): string | undefined {
  const host = hostname.toLowerCase();
  const direct = REVIEW_DOMAIN_MAP.get(host);
  if (direct) return direct;
  const lastDot = host.lastIndexOf('.');
  if (lastDot <= 0) return undefined;
  const prevDot = host.lastIndexOf('.', lastDot - 1);
  if (prevDot === -1) return undefined;
  return REVIEW_DOMAIN_MAP.get(host.slice(prevDot + 1));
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

interface LocalSeoScanResult {
  pageText: string;
  ogSiteName: string | undefined;
  schemaName: string | undefined;
  headTitle: string | undefined;
  schemaStreetAddress: string | undefined;
  hasMapsIframe: boolean;
}

function scanLocalSeoDom(
  root: DomNode | undefined,
  baseUrl: URL,
  needBusinessName: boolean,
  details: LocalSEODetails,
): LocalSeoScanResult {
  let hasBody = false;
  let foundOgSiteName = false;
  let ogSiteName: string | undefined;
  let schemaName: string | undefined;
  let foundHeadTitle = false;
  let headTitle: string | undefined;
  let foundFallbackTitle = false;
  let fallbackTitle: string | undefined;
  let schemaStreetAddress: string | undefined;
  let hasMapsIframe = false;

  const baseIsGoogleReview = isGoogleReviewUrl(baseUrl);
  const baseReviewPlatform = matchReviewDomain(baseUrl.hostname);
  const seenReviewPlatforms = new Set<string>();
  const bodyTextParts: string[] = [];
  const fallbackTextParts: string[] = [];

  if (!root) {
    return {
      pageText: '',
      ogSiteName,
      schemaName,
      headTitle,
      schemaStreetAddress,
      hasMapsIframe,
    };
  }

  const nodeStack: DomNode[] = [root];
  const flagStack: number[] = [0];

  while (nodeStack.length > 0) {
    const node = nodeStack.pop()!;
    const flags = flagStack.pop()!;

    if (node.type === 'text') {
      const data = node.data;
      if (data && (flags & FLAG_IN_HIDDEN) === 0) {
        if ((flags & FLAG_IN_BODY) !== 0) {
          bodyTextParts.push(data);
        } else if (!hasBody) {
          fallbackTextParts.push(data);
        }
      }
      continue;
    }

    if (node.type === 'comment') {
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
      case 'body': {
        hasBody = true;
        break;
      }
      case 'meta': {
        if (!foundOgSiteName && attribs.property === 'og:site_name') {
          foundOgSiteName = true;
          ogSiteName = attribs.content?.trim();
        }
        break;
      }
      case 'title': {
        if (needBusinessName) {
          if (!foundHeadTitle && (flags & FLAG_IN_HEAD) !== 0) {
            foundHeadTitle = true;
            headTitle = getNodeText(node).split('|')[0]?.trim();
          } else if (
            !foundHeadTitle &&
            !foundFallbackTitle &&
            (flags & (FLAG_IN_BODY | FLAG_IN_SVG)) === 0
          ) {
            foundFallbackTitle = true;
            fallbackTitle = getNodeText(node).split('|')[0]?.trim();
          }
        }
        break;
      }
      case 'script': {
        if (attribs.type !== undefined) {
          const typeAttr = attribs.type.split(';', 1)[0].trim().toLowerCase();
          if (typeAttr === 'application/ld+json') {
            const content = getNodeText(node);
            if (content) {
              if (
                !details.schemaLocalBusiness &&
                (content.includes('LocalBusiness') ||
                  content.includes('Organization') ||
                  content.includes('Store'))
              ) {
                details.schemaLocalBusiness = true;
              }
              if (
                !details.hoursOfOperation &&
                (content.includes('openingHours') ||
                  content.includes('OpeningHoursSpecification'))
              ) {
                details.hoursOfOperation = true;
              }
              if (needBusinessName && !schemaName) {
                const match = SCHEMA_NAME_RE.exec(content);
                if (match) schemaName = match[1].trim();
              }
              if (!schemaStreetAddress) {
                const addrMatch = STREET_ADDRESS_RE.exec(content);
                if (addrMatch) schemaStreetAddress = addrMatch[1];
              }
            }
          }
        }
        break;
      }
      case 'iframe': {
        if (!hasMapsIframe && attribs.src !== undefined && attribs.src.includes('maps')) {
          hasMapsIframe = true;
        }
        break;
      }
      case 'a': {
        const href = attribs.href;
        if (!details.contactPage) {
          if ((href && CONTACT_RE.test(href)) || CONTACT_RE.test(getNodeText(node))) {
            details.contactPage = true;
          }
        }

        if (href !== undefined) {
          const trimmedHref = href.trim();
          if (trimmedHref) {
            if (trimmedHref.startsWith('#')) {
              if (baseIsGoogleReview && !seenReviewPlatforms.has('Google')) {
                seenReviewPlatforms.add('Google');
                details.reviewPlatformLinks.push('Google');
              }
              if (baseReviewPlatform && !seenReviewPlatforms.has(baseReviewPlatform)) {
                seenReviewPlatforms.add(baseReviewPlatform);
                details.reviewPlatformLinks.push(baseReviewPlatform);
              }
            } else {
              const parsed = parseHttpUrl(trimmedHref, baseUrl);
              if (parsed) {
                if (isGoogleReviewUrl(parsed) && !seenReviewPlatforms.has('Google')) {
                  seenReviewPlatforms.add('Google');
                  details.reviewPlatformLinks.push('Google');
                }
                const platform = matchReviewDomain(parsed.hostname);
                if (platform && !seenReviewPlatforms.has(platform)) {
                  seenReviewPlatforms.add(platform);
                  details.reviewPlatformLinks.push(platform);
                }
              }
            }
          }
        }
        break;
      }
    }

    const children = node.children;
    if (children && children.length > 0) {
      let childFlags = flags;
      if (tag === 'head') childFlags |= FLAG_IN_HEAD;
      if (tag === 'body') childFlags |= FLAG_IN_BODY;
      if (tag === 'svg') childFlags |= FLAG_IN_SVG;
      if (tag === 'script' || tag === 'style' || tag === 'noscript') childFlags |= FLAG_IN_HIDDEN;

      for (let i = children.length - 1; i >= 0; i--) {
        nodeStack.push(children[i]);
        flagStack.push(childFlags);
      }
    }
  }

  return {
    pageText: (hasBody ? bodyTextParts : fallbackTextParts).join(''),
    ogSiteName,
    schemaName,
    headTitle: foundHeadTitle ? headTitle : fallbackTitle,
    schemaStreetAddress,
    hasMapsIframe,
  };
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

  // Single-pass DOM scan for visible text, JSON-LD, meta, maps iframe, review links, contact link
  const baseUrl = new URL(finalUrl);
  const { pageText, ogSiteName, schemaName, headTitle, schemaStreetAddress, hasMapsIframe } =
    scanLocalSeoDom(getRootNode($), baseUrl, !details.businessName, details);

  // Try to detect business name if not provided
  if (!details.businessName) {
    details.businessName = ogSiteName || schemaName || headTitle || null;
  }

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
  } else if (schemaStreetAddress) {
    details.address = { found: true, value: schemaStreetAddress };
  } else {
    const addressMatch = STREET_ADDRESS_RE.exec(html);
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
    html.includes('google.com/maps') || html.includes('maps.google.com') || hasMapsIframe;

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
  for (let i = 0; i < SERVICE_AREA_PATTERNS.length; i++) {
    const pattern = SERVICE_AREA_PATTERNS[i];
    if (lowerText.includes(pattern)) {
      details.serviceAreas.push(pattern);
    }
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
