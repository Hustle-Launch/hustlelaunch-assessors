import {
  AssessmentResult,
  Issue,
  normalizeUrl,
  extractDomain,
  fetchPage,
  parseHtml,
  calculateGrade,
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

const LOCAL_KEYWORDS = [
  'local', 'near me', 'nearby', 'area', 'region', 'city', 'town', 'county',
  'neighborhood', 'community', 'serving', 'service area', 'location',
];

const PHONE_REGEX = /(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g;
const ADDRESS_REGEX = /\d{1,5}\s[\w\s]{1,50}(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|court|ct|place|pl)[\s,]+[\w\s]+,?\s*[A-Z]{2}\s*\d{5}(?:-\d{4})?/gi;

export async function assessLocalSEO(inputUrl: string, options?: { businessName?: string }): Promise<AssessmentResult> {
  const url = normalizeUrl(inputUrl);
  const domain = extractDomain(url);
  const issues: Issue[] = [];
  const recommendations: string[] = [];
  let score = 100;

  const details: LocalSEODetails = {
    businessName: options?.businessName || null,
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
  try {
    const result = await fetchPage(url);
    html = result.html;
    $ = parseHtml(html);
  } catch (error) {
    issues.push({
      severity: 'critical',
      category: 'Accessibility',
      message: `Failed to fetch page: ${error}`,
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

  // Try to detect business name if not provided
  if (!details.businessName) {
    const ogSiteName = $('meta[property="og:site_name"]').attr('content');
    const schemaName = $('script[type="application/ld+json"]').text().match(/"name"\s*:\s*"([^"]+)"/)?.[1];
    details.businessName = ogSiteName || schemaName || $('title').first().text().split('|')[0]?.trim() || null;
  }

  // Check for phone numbers
  const pageText = $('body').text();
  const phones = pageText.match(PHONE_REGEX) || [];
  const uniquePhones = [...new Set(phones)];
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
  const addresses = pageText.match(ADDRESS_REGEX) || [];
  if (addresses.length > 0) {
    details.address = { found: true, value: addresses[0] };
  } else {
    // Try to find address in structured data
    const addressMatch = html.match(/"streetAddress"\s*:\s*"([^"]+)"/);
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
  const ldJsonScripts = $('script[type="application/ld+json"]');
  ldJsonScripts.each((_, el) => {
    const content = $(el).html() || '';
    if (content.includes('LocalBusiness') || content.includes('Organization') || content.includes('Store')) {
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
  details.googleMapsEmbed = html.includes('google.com/maps') || html.includes('maps.google.com') || $('iframe[src*="maps"]').length > 0;
  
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
  const foundKeywords = LOCAL_KEYWORDS.filter(kw => lowerText.includes(kw));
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

  // Check for review platform links
  const reviewPlatforms = [
    { name: 'Google', patterns: ['google.com/maps', 'g.page', 'business.google'] },
    { name: 'Yelp', patterns: ['yelp.com'] },
    { name: 'Facebook', patterns: ['facebook.com'] },
    { name: 'TripAdvisor', patterns: ['tripadvisor.com'] },
    { name: 'BBB', patterns: ['bbb.org'] },
    { name: 'Trustpilot', patterns: ['trustpilot.com'] },
  ];

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    for (const platform of reviewPlatforms) {
      if (platform.patterns.some(p => href.includes(p))) {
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

  // Check for contact page
  const contactLinks = $('a[href*="contact"], a:contains("Contact")').length;
  details.contactPage = contactLinks > 0;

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
    const hoursKeywords = ['hours', 'open', 'monday', 'tuesday', 'am', 'pm'];
    const hasHoursText = hoursKeywords.some(kw => lowerText.includes(kw));
    details.hoursOfOperation = hasHoursText;
  }

  if (!details.hoursOfOperation) {
    score -= 5;
    issues.push({
      severity: 'info',
      category: 'Local Info',
      message: 'Business hours not clearly displayed',
      impact: 'Customers may not know when you\'re open',
    });
    recommendations.push('Display business hours prominently, ideally in schema markup');
  }

  // NAP consistency check (simplified - checking if name/address/phone appear together)
  if (details.businessName && details.address.found && details.phone.found) {
    details.napConsistency.score = 100;
  } else {
    const missing = [];
    if (!details.businessName) missing.push('name');
    if (!details.address.found) missing.push('address');
    if (!details.phone.found) missing.push('phone');
    details.napConsistency.issues = missing.map(m => `Missing ${m}`);
    details.napConsistency.score = Math.round((3 - missing.length) / 3 * 100);
  }

  // Check for service areas
  const serviceAreaPatterns = ['service area', 'serving', 'we serve', 'locations'];
  serviceAreaPatterns.forEach(pattern => {
    if (lowerText.includes(pattern)) {
      details.serviceAreas.push(pattern);
    }
  });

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
