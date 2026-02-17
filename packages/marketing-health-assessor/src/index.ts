import {
  AssessmentResult,
  Issue,
  normalizeUrl,
  fetchPage,
  parseHtml,
  calculateGrade,
} from '@hustlelaunch/assessor-shared';

export interface MarketingHealthDetails {
  socialMedia: {
    platforms: string[];
    links: Record<string, string>;
    hasShareButtons: boolean;
  };
  emailCapture: {
    formsFound: number;
    hasNewsletterSignup: boolean;
    hasPopup: boolean;
    leadMagnets: string[];
  };
  ctas: {
    count: number;
    types: string[];
    aboveFold: boolean;
  };
  content: {
    hasBlog: boolean;
    blogUrl: string | null;
    lastUpdated: string | null;
    wordCount: number;
  };
  analytics: {
    googleAnalytics: boolean;
    facebookPixel: boolean;
    otherTracking: string[];
  };
  trust: {
    testimonials: boolean;
    reviews: boolean;
    certifications: string[];
    pressLogos: boolean;
  };
  conversion: {
    freeTrial: boolean;
    pricing: boolean;
    demo: boolean;
    consultation: boolean;
  };
}

const SOCIAL_PLATFORMS = [
  { name: 'Facebook', patterns: ['facebook.com', 'fb.com'] },
  { name: 'Twitter/X', patterns: ['twitter.com', 'x.com'] },
  { name: 'Instagram', patterns: ['instagram.com'] },
  { name: 'LinkedIn', patterns: ['linkedin.com'] },
  { name: 'YouTube', patterns: ['youtube.com', 'youtu.be'] },
  { name: 'TikTok', patterns: ['tiktok.com'] },
  { name: 'Pinterest', patterns: ['pinterest.com'] },
  { name: 'Threads', patterns: ['threads.net'] },
];

const CTA_KEYWORDS = [
  'get started', 'sign up', 'subscribe', 'buy now', 'shop now', 'learn more',
  'contact us', 'free trial', 'book now', 'schedule', 'download', 'try free',
  'request demo', 'get quote', 'call now', 'start free', 'join', 'register',
];

export async function assessMarketingHealth(inputUrl: string): Promise<AssessmentResult> {
  const url = normalizeUrl(inputUrl);
  const issues: Issue[] = [];
  const recommendations: string[] = [];
  let score = 100;

  const details: MarketingHealthDetails = {
    socialMedia: {
      platforms: [],
      links: {},
      hasShareButtons: false,
    },
    emailCapture: {
      formsFound: 0,
      hasNewsletterSignup: false,
      hasPopup: false,
      leadMagnets: [],
    },
    ctas: {
      count: 0,
      types: [],
      aboveFold: false,
    },
    content: {
      hasBlog: false,
      blogUrl: null,
      lastUpdated: null,
      wordCount: 0,
    },
    analytics: {
      googleAnalytics: false,
      facebookPixel: false,
      otherTracking: [],
    },
    trust: {
      testimonials: false,
      reviews: false,
      certifications: [],
      pressLogos: false,
    },
    conversion: {
      freeTrial: false,
      pricing: false,
      demo: false,
      consultation: false,
    },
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
      impact: 'Cannot assess marketing health',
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

  const pageText = $('body').text().toLowerCase();
  details.content.wordCount = pageText.split(/\s+/).length;

  // Check social media presence
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    for (const platform of SOCIAL_PLATFORMS) {
      if (platform.patterns.some(p => href.includes(p))) {
        if (!details.socialMedia.platforms.includes(platform.name)) {
          details.socialMedia.platforms.push(platform.name);
          details.socialMedia.links[platform.name] = href;
        }
      }
    }
  });

  // Check for share buttons
  const shareButtonIndicators = ['share', 'addthis', 'sharethis', 'social-share', 'share-buttons'];
  details.socialMedia.hasShareButtons = shareButtonIndicators.some(ind => html.toLowerCase().includes(ind));

  if (details.socialMedia.platforms.length === 0) {
    score -= 15;
    issues.push({
      severity: 'critical',
      category: 'Social Media',
      message: 'No social media links found',
      impact: 'Missing opportunity to build community and reach',
    });
    recommendations.push('Add links to your active social media profiles');
  } else if (details.socialMedia.platforms.length < 3) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Social Media',
      message: `Only ${details.socialMedia.platforms.length} social platform(s) linked`,
      impact: 'Limited social reach',
    });
    recommendations.push('Consider expanding to more social platforms');
  }

  // Check email capture
  const forms = $('form');
  forms.each((_, el) => {
    const formHtml = $(el).html()?.toLowerCase() || '';
    const hasEmail = formHtml.includes('email') || formHtml.includes('type="email"');
    if (hasEmail) {
      details.emailCapture.formsFound++;
      
      if (formHtml.includes('newsletter') || formHtml.includes('subscribe') || formHtml.includes('signup')) {
        details.emailCapture.hasNewsletterSignup = true;
      }
    }
  });

  // Check for lead magnets
  const leadMagnetKeywords = ['free guide', 'ebook', 'whitepaper', 'checklist', 'template', 'free download', 'toolkit'];
  leadMagnetKeywords.forEach(kw => {
    if (pageText.includes(kw)) {
      details.emailCapture.leadMagnets.push(kw);
    }
  });

  // Check for popups (common implementations)
  const popupIndicators = ['popup', 'modal', 'overlay', 'lightbox', 'exit-intent'];
  details.emailCapture.hasPopup = popupIndicators.some(ind => html.toLowerCase().includes(ind));

  if (!details.emailCapture.hasNewsletterSignup && details.emailCapture.formsFound === 0) {
    score -= 15;
    issues.push({
      severity: 'critical',
      category: 'Email Marketing',
      message: 'No email capture forms found',
      impact: 'Cannot build email list for marketing',
    });
    recommendations.push('Add email signup forms to capture leads');
  }

  if (details.emailCapture.leadMagnets.length === 0) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Lead Generation',
      message: 'No lead magnets detected',
      impact: 'Missing incentive for email signups',
    });
    recommendations.push('Create valuable lead magnets (guides, checklists, templates)');
  }

  // Check CTAs
  const buttons = $('button, a.btn, a.button, [class*="cta"], [class*="btn"]');
  buttons.each((_, el) => {
    const text = $(el).text().toLowerCase().trim();
    const matchedCta = CTA_KEYWORDS.find(kw => text.includes(kw));
    if (matchedCta && !details.ctas.types.includes(matchedCta)) {
      details.ctas.types.push(matchedCta);
      details.ctas.count++;
    }
  });

  // Check above fold CTA (simplified - check header/hero area)
  const headerHero = $('header, [class*="hero"], [class*="banner"]').first().text().toLowerCase();
  details.ctas.aboveFold = CTA_KEYWORDS.some(kw => headerHero.includes(kw));

  if (details.ctas.count === 0) {
    score -= 15;
    issues.push({
      severity: 'critical',
      category: 'Conversion',
      message: 'No clear CTAs found',
      impact: 'Visitors don\'t know what action to take',
    });
    recommendations.push('Add clear, compelling calls-to-action throughout the page');
  }

  if (!details.ctas.aboveFold) {
    score -= 8;
    issues.push({
      severity: 'warning',
      category: 'Conversion',
      message: 'No CTA visible above the fold',
      impact: 'Users may leave before seeing conversion options',
    });
    recommendations.push('Add a prominent CTA in the hero section');
  }

  // Check for blog
  const blogIndicators = ['blog', 'news', 'articles', 'posts', 'insights', 'resources'];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const text = $(el).text().toLowerCase();
    if (blogIndicators.some(ind => href.includes(ind) || text.includes(ind))) {
      details.content.hasBlog = true;
      details.content.blogUrl = href.startsWith('http') ? href : url + href;
    }
  });

  if (!details.content.hasBlog) {
    score -= 10;
    issues.push({
      severity: 'warning',
      category: 'Content Marketing',
      message: 'No blog or content section found',
      impact: 'Missing SEO and thought leadership opportunity',
    });
    recommendations.push('Start a blog to drive organic traffic and establish authority');
  }

  // Check analytics
  details.analytics.googleAnalytics = html.includes('google-analytics.com') || 
    html.includes('googletagmanager.com') || 
    html.includes('gtag(') ||
    html.includes('ga(');
  
  details.analytics.facebookPixel = html.includes('facebook.com/tr') || 
    html.includes('fbq(') ||
    html.includes('connect.facebook.net');

  // Check other tracking
  const trackingServices = [
    { name: 'Hotjar', pattern: 'hotjar.com' },
    { name: 'Mixpanel', pattern: 'mixpanel.com' },
    { name: 'Segment', pattern: 'segment.com' },
    { name: 'HubSpot', pattern: 'hubspot.com' },
    { name: 'Intercom', pattern: 'intercom.io' },
    { name: 'Drift', pattern: 'drift.com' },
    { name: 'Crisp', pattern: 'crisp.chat' },
  ];

  trackingServices.forEach(service => {
    if (html.includes(service.pattern)) {
      details.analytics.otherTracking.push(service.name);
    }
  });

  if (!details.analytics.googleAnalytics) {
    score -= 10;
    issues.push({
      severity: 'critical',
      category: 'Analytics',
      message: 'Google Analytics not detected',
      impact: 'Cannot measure marketing effectiveness',
    });
    recommendations.push('Install Google Analytics to track website performance');
  }

  // Check trust elements
  const trustKeywords = ['testimonial', 'review', 'client', 'customer', 'success stor'];
  details.trust.testimonials = trustKeywords.some(kw => pageText.includes(kw));
  
  const reviewPatterns = ['star', 'rating', '★', '⭐'];
  details.trust.reviews = reviewPatterns.some(p => pageText.includes(p) || html.includes(p));

  // Check for press/trust badges
  const pressIndicators = ['featured in', 'as seen on', 'trusted by', 'partners', 'clients include'];
  details.trust.pressLogos = pressIndicators.some(ind => pageText.includes(ind));

  if (!details.trust.testimonials && !details.trust.reviews) {
    score -= 8;
    issues.push({
      severity: 'warning',
      category: 'Social Proof',
      message: 'No testimonials or reviews found',
      impact: 'Reduced trust and conversion rate',
    });
    recommendations.push('Add customer testimonials and reviews');
  }

  // Check conversion elements
  details.conversion.freeTrial = pageText.includes('free trial') || pageText.includes('try free');
  details.conversion.pricing = pageText.includes('pricing') || $('a[href*="pricing"]').length > 0;
  details.conversion.demo = pageText.includes('demo') || pageText.includes('schedule');
  details.conversion.consultation = pageText.includes('consultation') || pageText.includes('free quote');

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
