import {
  AssessmentResult,
  AssessorOptions,
  DomNode,
  Issue,
  normalizeUrl,
  fetchPage,
  parseHtml,
  parseHttpUrl,
  getRootNode,
  getNodeText,
  hasClassToken,
  isDomElement,
  calculateGrade,
  formatErrorMessage,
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

const SOCIAL_DOMAIN_MAP = new Map<string, string>([
  ['facebook.com', 'Facebook'],
  ['fb.com', 'Facebook'],
  ['twitter.com', 'Twitter/X'],
  ['x.com', 'Twitter/X'],
  ['instagram.com', 'Instagram'],
  ['linkedin.com', 'LinkedIn'],
  ['youtube.com', 'YouTube'],
  ['youtu.be', 'YouTube'],
  ['tiktok.com', 'TikTok'],
  ['pinterest.com', 'Pinterest'],
  ['threads.net', 'Threads'],
]);

const CTA_KEYWORDS = [
  'get started',
  'sign up',
  'subscribe',
  'buy now',
  'shop now',
  'learn more',
  'contact us',
  'free trial',
  'book now',
  'schedule',
  'download',
  'try free',
  'request demo',
  'get quote',
  'call now',
  'start free',
  'join',
  'register',
];

const LEAD_MAGNET_KEYWORDS = [
  'free guide',
  'ebook',
  'whitepaper',
  'checklist',
  'template',
  'free download',
  'toolkit',
];

const TRACKING_SERVICES = [
  { name: 'Hotjar', pattern: 'hotjar.com' },
  { name: 'Mixpanel', pattern: 'mixpanel.com' },
  { name: 'Segment', pattern: 'segment.com' },
  { name: 'HubSpot', pattern: 'hubspot.com' },
  { name: 'Intercom', pattern: 'intercom.io' },
  { name: 'Drift', pattern: 'drift.com' },
  { name: 'Crisp', pattern: 'crisp.chat' },
];

const TRUST_KEYWORDS = ['testimonial', 'review', 'client', 'customer', 'success stor'];
const REVIEW_PATTERNS = ['star', 'rating', '★', '⭐'];
const PRESS_INDICATORS = ['featured in', 'as seen on', 'trusted by', 'partners', 'clients include'];

const BLOG_PATH_REGEX = /(?:^|\/)(?:blog|news|articles|posts|insights|resources)(?:\/|$)/i;
const BLOG_TEXT_REGEX = /\b(?:blog|news|articles|posts|insights|resources)\b/i;
const SHARE_BUTTON_RE = /share|addthis/i;
const POPUP_RE = /popup|modal|overlay|lightbox|exit-intent/i;
const FORM_EMAIL_RE = /email/i;
const FORM_NEWSLETTER_RE = /newsletter|subscribe|signup/i;
const UNICODE_SPACE_RE = /\s/;

const FLAG_IN_BODY = 1 << 0;
const FLAG_IN_HIDDEN = 1 << 1;
const FLAG_IN_HERO = 1 << 2;

function matchSocialPlatform(hostname: string): string | undefined {
  const host = hostname.toLowerCase();
  const direct = SOCIAL_DOMAIN_MAP.get(host);
  if (direct) return direct;
  const lastDot = host.lastIndexOf('.');
  if (lastDot <= 0) return undefined;
  const prevDot = host.lastIndexOf('.', lastDot - 1);
  if (prevDot === -1) return undefined;
  return SOCIAL_DOMAIN_MAP.get(host.slice(prevDot + 1));
}

function countWords(text: string): number {
  let count = 0;
  let inWord = false;
  const len = text.length;
  for (let i = 0; i < len; i++) {
    const c = text.charCodeAt(i);
    const isSpace =
      c === 32 ||
      (c >= 9 && c <= 13) ||
      (c >= 160 && UNICODE_SPACE_RE.test(text[i]));
    if (isSpace) {
      inWord = false;
    } else if (!inWord) {
      inWord = true;
      count++;
    }
  }
  return count;
}

function inspectFormSubtree(formNode: DomNode): { hasEmail: boolean; hasNewsletter: boolean } {
  let hasEmail = false;
  let hasNewsletter = false;
  const children = formNode.children;
  if (!children || children.length === 0) {
    return { hasEmail, hasNewsletter };
  }

  const stack: DomNode[] = [];
  for (let i = children.length - 1; i >= 0; i--) {
    stack.push(children[i]);
  }

  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur.type === 'text' || cur.type === 'comment') {
      const data = cur.data;
      if (data) {
        if (!hasEmail && FORM_EMAIL_RE.test(data)) hasEmail = true;
        if (!hasNewsletter && FORM_NEWSLETTER_RE.test(data)) hasNewsletter = true;
        if (hasEmail && hasNewsletter) return { hasEmail, hasNewsletter };
      }
      continue;
    }

    if (isDomElement(cur)) {
      const attribs = cur.attribs;
      for (const key in attribs) {
        const val = attribs[key];
        if (!hasEmail && (FORM_EMAIL_RE.test(key) || FORM_EMAIL_RE.test(val))) {
          hasEmail = true;
        }
        if (!hasNewsletter && (FORM_NEWSLETTER_RE.test(key) || FORM_NEWSLETTER_RE.test(val))) {
          hasNewsletter = true;
        }
        if (hasEmail && hasNewsletter) return { hasEmail, hasNewsletter };
      }
    }

    const curChildren = cur.children;
    if (curChildren && curChildren.length > 0) {
      for (let i = curChildren.length - 1; i >= 0; i--) {
        stack.push(curChildren[i]);
      }
    }
  }

  return { hasEmail, hasNewsletter };
}

function scanMarketingDom(
  root: DomNode | undefined,
  baseUrl: URL,
  details: MarketingHealthDetails,
): { visibleText: string; hasPricingLink: boolean } {
  if (!root) return { visibleText: '', hasPricingLink: false };

  let hasBody = false;
  let hasPricingLink = false;
  const baseSocialPlatform = matchSocialPlatform(baseUrl.hostname);
  const seenSocial = new Set<string>();
  const seenCtaTypes = new Set<string>();
  const heroTextParts: string[] = [];
  const bodyTextParts: string[] = [];
  const fallbackTextParts: string[] = [];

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
    const cls = attribs.class;

    if (tag === 'body') {
      hasBody = true;
    }

    const isHeroAreaNode =
      tag === 'header' || (cls !== undefined && (cls.includes('hero') || cls.includes('banner')));
    if (isHeroAreaNode && (flags & FLAG_IN_HERO) === 0) {
      heroTextParts.push(getNodeText(node));
    }

    const isCtaCandidate =
      tag === 'button' ||
      (cls !== undefined &&
        (cls.includes('cta') || cls.includes('btn') || (tag === 'a' && hasClassToken(cls, 'button'))));
    if (isCtaCandidate) {
      const text = getNodeText(node).toLowerCase().trim();
      if (text) {
        for (let i = 0; i < CTA_KEYWORDS.length; i++) {
          const kw = CTA_KEYWORDS[i];
          if (text.includes(kw)) {
            if (!seenCtaTypes.has(kw)) {
              seenCtaTypes.add(kw);
              details.ctas.types.push(kw);
              details.ctas.count++;
            }
            break;
          }
        }
      }
    }

    if (tag === 'a' && attribs.href !== undefined) {
      const hrefAttr = attribs.href;
      if (!hasPricingLink && hrefAttr.includes('pricing')) {
        hasPricingLink = true;
      }

      const rawHref = hrefAttr.trim();
      if (rawHref) {
        if (rawHref.startsWith('#')) {
          if (baseSocialPlatform && !seenSocial.has(baseSocialPlatform)) {
            const parsed = parseHttpUrl(rawHref, baseUrl);
            if (parsed) {
              seenSocial.add(baseSocialPlatform);
              details.socialMedia.platforms.push(baseSocialPlatform);
              details.socialMedia.links[baseSocialPlatform] = parsed.href;
            }
          }
        } else {
          const parsed = parseHttpUrl(rawHref, baseUrl);
          if (parsed) {
            const platform = matchSocialPlatform(parsed.hostname);
            if (platform && !seenSocial.has(platform)) {
              seenSocial.add(platform);
              details.socialMedia.platforms.push(platform);
              details.socialMedia.links[platform] = parsed.href;
            }

            if (!details.content.hasBlog) {
              if (
                BLOG_PATH_REGEX.test(parsed.pathname) ||
                BLOG_TEXT_REGEX.test(getNodeText(node).trim())
              ) {
                details.content.hasBlog = true;
                details.content.blogUrl = parsed.href;
              }
            }
          }
        }
      }
    } else if (tag === 'form') {
      const { hasEmail, hasNewsletter } = inspectFormSubtree(node);
      if (hasEmail) {
        details.emailCapture.formsFound++;
        if (hasNewsletter) {
          details.emailCapture.hasNewsletterSignup = true;
        }
      }
    }

    const children = node.children;
    if (children && children.length > 0) {
      let childFlags = flags;
      if (tag === 'body') childFlags |= FLAG_IN_BODY;
      if (tag === 'script' || tag === 'style' || tag === 'noscript') childFlags |= FLAG_IN_HIDDEN;
      if (isHeroAreaNode) childFlags |= FLAG_IN_HERO;

      for (let i = children.length - 1; i >= 0; i--) {
        nodeStack.push(children[i]);
        flagStack.push(childFlags);
      }
    }
  }

  if (heroTextParts.length > 0) {
    const headerHero = heroTextParts.join(' ').toLowerCase();
    details.ctas.aboveFold = CTA_KEYWORDS.some((kw) => headerHero.includes(kw));
  }

  return {
    visibleText: (hasBody ? bodyTextParts : fallbackTextParts).join(''),
    hasPricingLink,
  };
}

export async function assessMarketingHealth(
  inputUrl: string,
  options?: AssessorOptions,
): Promise<AssessmentResult<MarketingHealthDetails>> {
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

  // Single-pass DOM scan for visible text, social links, forms, CTAs, blog, pricing
  const baseUrl = new URL(finalUrl);
  const { visibleText, hasPricingLink } = scanMarketingDom(getRootNode($), baseUrl, details);
  const pageText = visibleText.toLowerCase();
  details.content.wordCount = countWords(visibleText);

  // Check for share buttons without allocating html.toLowerCase()
  details.socialMedia.hasShareButtons = SHARE_BUTTON_RE.test(html);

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

  // Check for lead magnets
  for (let i = 0; i < LEAD_MAGNET_KEYWORDS.length; i++) {
    const kw = LEAD_MAGNET_KEYWORDS[i];
    if (pageText.includes(kw)) {
      details.emailCapture.leadMagnets.push(kw);
    }
  }

  // Check for popups (common implementations) without allocating html.toLowerCase()
  details.emailCapture.hasPopup = POPUP_RE.test(html);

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

  if (details.ctas.count === 0) {
    score -= 15;
    issues.push({
      severity: 'critical',
      category: 'Conversion',
      message: 'No clear CTAs found',
      impact: "Visitors don't know what action to take",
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
  details.analytics.googleAnalytics =
    html.includes('google-analytics.com') ||
    html.includes('googletagmanager.com') ||
    html.includes('gtag(') ||
    html.includes('ga(');

  details.analytics.facebookPixel =
    html.includes('facebook.com/tr') ||
    html.includes('fbq(') ||
    html.includes('connect.facebook.net');

  // Check other tracking
  for (let i = 0; i < TRACKING_SERVICES.length; i++) {
    const service = TRACKING_SERVICES[i];
    if (html.includes(service.pattern)) {
      details.analytics.otherTracking.push(service.name);
    }
  }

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
  details.trust.testimonials = TRUST_KEYWORDS.some((kw) => pageText.includes(kw));
  details.trust.reviews = REVIEW_PATTERNS.some((p) => pageText.includes(p) || html.includes(p));

  // Check for press/trust badges
  details.trust.pressLogos = PRESS_INDICATORS.some((ind) => pageText.includes(ind));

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
  details.conversion.freeTrial =
    pageText.includes('free trial') || pageText.includes('try free');
  details.conversion.pricing = pageText.includes('pricing') || hasPricingLink;
  details.conversion.demo = pageText.includes('demo') || pageText.includes('schedule');
  details.conversion.consultation =
    pageText.includes('consultation') || pageText.includes('free quote');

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
