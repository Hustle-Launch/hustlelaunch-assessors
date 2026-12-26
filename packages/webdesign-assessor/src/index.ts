import {
  AssessmentResult,
  AssessorOptions,
  DomNode,
  Issue,
  normalizeUrl,
  fetchPage,
  parseHtml,
  getRootNode,
  getNodeText,
  hasClassToken,
  isDomElement,
  calculateGrade,
  formatErrorMessage,
} from '@hustlelaunch/assessor-shared';

export interface WebDesignDetails {
  mobile: {
    hasViewport: boolean;
    viewportContent: string | null;
    responsiveImages: boolean;
    mediaQueries: boolean;
    touchFriendly: boolean;
  };
  performance: {
    loadTimeMs: number;
    htmlSizeKb: number;
    inlineStyles: number;
    inlineScripts: number;
    externalScripts: number;
    externalStyles: number;
    images: number;
    lazyLoadedImages: number;
  };
  accessibility: {
    hasLangAttr: boolean;
    hasSkipLink: boolean;
    formLabels: { total: number; labeled: number };
    altTexts: { total: number; withAlt: number };
    ariaLandmarks: number;
    colorContrast: boolean;
    focusVisible: boolean;
  };
  conversion: {
    ctaButtons: number;
    forms: number;
    aboveFoldCta: boolean;
    contactInfo: boolean;
    trustElements: number;
  };
  visualHierarchy: {
    hasHero: boolean;
    headingStructure: { h1: number; h2: number; h3: number; h4: number };
    whitespace: boolean;
    readableFonts: boolean;
    consistentStyling: boolean;
  };
  navigation: {
    hasMainNav: boolean;
    navLinks: number;
    hasFooter: boolean;
    footerLinks: number;
    hasBreadcrumbs: boolean;
    hasSearch: boolean;
  };
}

const NON_LABELED_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
const PHONE_CONTACT_REGEX = /(?<!\d)\d{3}[-.\s]?\d{3}[-.\s]?\d{4}(?!\d)/;
const CTA_KEYWORDS = [
  'get started',
  'sign up',
  'buy',
  'contact',
  'call',
  'book',
  'schedule',
  'free',
  'try',
  'demo',
];
const TRUST_PATTERNS = [
  'testimonial',
  'review',
  'client',
  'partner',
  'trusted',
  'certified',
  'award',
  'guarantee',
];

const LANDMARK_TAGS = new Set(['main', 'nav', 'header', 'footer']);
const LANDMARK_ROLES = new Set(['main', 'navigation', 'banner', 'contentinfo']);

// Bitmask flags for ancestor state carried during single-pass DOM traversal
const FLAG_IN_PICTURE = 1 << 0;
const FLAG_IN_LABEL = 1 << 1;
const FLAG_IN_HEADER = 1 << 2;
const FLAG_IN_NAV = 1 << 3;
const FLAG_IN_FOOTER = 1 << 4;
const FLAG_IN_BODY = 1 << 5;
const FLAG_IN_HIDDEN = 1 << 6;
const FLAG_IN_HERO = 1 << 7;

function scanWebDesignDom(root: DomNode | undefined, details: WebDesignDetails): string {
  if (!root) return '';

  let foundViewport = false;
  let foundHtml = false;
  let hasBody = false;
  let seenFirstSection = false;
  let firstSectionNode: DomNode | undefined;

  const labelForIds = new Set<string>();
  const pendingInputIds: string[] = [];
  const heroTextParts: string[] = [];
  const bodyTextParts: string[] = [];
  const fallbackTextParts: string[] = [];

  // Parallel stacks avoid per-node wrapper object allocations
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
    const role = attribs.role;
    const id = attribs.id;

    if (attribs.style !== undefined) {
      details.performance.inlineStyles++;
    }

    const isNav =
      tag === 'nav' ||
      role === 'navigation' ||
      hasClassToken(cls, 'nav') ||
      hasClassToken(cls, 'navigation') ||
      id === 'nav' ||
      id === 'navigation';
    if (isNav) {
      details.navigation.hasMainNav = true;
    }

    const isFooter =
      tag === 'footer' ||
      role === 'contentinfo' ||
      hasClassToken(cls, 'footer') ||
      id === 'footer';
    if (isFooter) {
      details.navigation.hasFooter = true;
    }

    if (LANDMARK_TAGS.has(tag) || (role !== undefined && LANDMARK_ROLES.has(role))) {
      details.accessibility.ariaLandmarks++;
    }

    const hasHeroOrBannerClass =
      cls !== undefined && (cls.includes('hero') || cls.includes('banner'));
    if (
      !details.visualHierarchy.hasHero &&
      (hasHeroOrBannerClass || (cls !== undefined && cls.includes('jumbotron')))
    ) {
      details.visualHierarchy.hasHero = true;
    }

    const isHeroAreaNode = tag === 'header' || hasHeroOrBannerClass;
    if (isHeroAreaNode && (flags & FLAG_IN_HERO) === 0) {
      heroTextParts.push(getNodeText(node));
    }

    if (!details.accessibility.hasSkipLink) {
      if (
        (tag === 'a' && (attribs.href === '#main' || attribs.href === '#content')) ||
        hasClassToken(cls, 'skip-link') ||
        hasClassToken(cls, 'skip-to-content')
      ) {
        details.accessibility.hasSkipLink = true;
      }
    }

    if (!details.navigation.hasBreadcrumbs) {
      if (
        (cls !== undefined && cls.includes('breadcrumb')) ||
        attribs['aria-label'] === 'breadcrumb'
      ) {
        details.navigation.hasBreadcrumbs = true;
      }
    }

    if (!details.navigation.hasSearch) {
      if (
        (tag === 'input' && attribs.type === 'search') ||
        (cls !== undefined && cls.includes('search')) ||
        role === 'search'
      ) {
        details.navigation.hasSearch = true;
      }
    }

    const isButtonOrLinkBtn =
      tag === 'button' ||
      (tag === 'a' && hasClassToken(cls, 'btn')) ||
      hasClassToken(cls, 'button');

    if (!details.mobile.touchFriendly && (isButtonOrLinkBtn || role === 'button')) {
      details.mobile.touchFriendly = true;
    }

    if (isButtonOrLinkBtn || (cls !== undefined && cls.includes('cta'))) {
      const text = getNodeText(node).toLowerCase();
      if (CTA_KEYWORDS.some((kw) => text.includes(kw))) {
        details.conversion.ctaButtons++;
      }
    }

    switch (tag) {
      case 'html': {
        if (!foundHtml) {
          foundHtml = true;
          details.accessibility.hasLangAttr = Boolean(attribs.lang?.trim());
        }
        break;
      }
      case 'body': {
        hasBody = true;
        break;
      }
      case 'meta': {
        if (!foundViewport && attribs.name !== undefined) {
          if (attribs.name.trim().toLowerCase() === 'viewport') {
            foundViewport = true;
            const viewportContent = (attribs.content || '').trim();
            details.mobile.hasViewport = viewportContent.length > 0;
            details.mobile.viewportContent = viewportContent || null;
          }
        }
        break;
      }
      case 'img': {
        details.performance.images++;
        details.accessibility.altTexts.total++;
        if (attribs.alt !== undefined) {
          details.accessibility.altTexts.withAlt++;
        }
        if (
          !details.mobile.responsiveImages &&
          (attribs.srcset || attribs.sizes || (flags & FLAG_IN_PICTURE) !== 0)
        ) {
          details.mobile.responsiveImages = true;
        }
        if (attribs.loading === 'lazy') {
          details.performance.lazyLoadedImages++;
        }
        break;
      }
      case 'script': {
        if (attribs.src !== undefined) {
          details.performance.externalScripts++;
        } else {
          details.performance.inlineScripts++;
        }
        break;
      }
      case 'link': {
        if (attribs.rel === 'stylesheet') {
          details.performance.externalStyles++;
        }
        break;
      }
      case 'label': {
        if (attribs.for) {
          labelForIds.add(attribs.for);
        }
        break;
      }
      case 'input':
      case 'select':
      case 'textarea': {
        const type = (attribs.type || '').trim().toLowerCase();
        if (!NON_LABELED_INPUT_TYPES.has(type)) {
          details.accessibility.formLabels.total++;
          const hasWrappedLabel = (flags & FLAG_IN_LABEL) !== 0;
          const hasAriaLabel =
            Boolean(attribs['aria-label']?.trim()) ||
            Boolean(attribs['aria-labelledby']?.trim());
          const hasPlaceholder = Boolean(attribs.placeholder?.trim());
          if (hasWrappedLabel || hasAriaLabel || hasPlaceholder) {
            details.accessibility.formLabels.labeled++;
          } else if (id) {
            pendingInputIds.push(id);
          }
        }
        break;
      }
      case 'form': {
        details.conversion.forms++;
        break;
      }
      case 'section': {
        if (!seenFirstSection) {
          seenFirstSection = true;
          firstSectionNode = node;
        }
        break;
      }
      case 'h1': {
        details.visualHierarchy.headingStructure.h1++;
        if ((flags & FLAG_IN_HEADER) !== 0) {
          details.visualHierarchy.hasHero = true;
        }
        break;
      }
      case 'h2': {
        details.visualHierarchy.headingStructure.h2++;
        break;
      }
      case 'h3': {
        details.visualHierarchy.headingStructure.h3++;
        break;
      }
      case 'h4': {
        details.visualHierarchy.headingStructure.h4++;
        break;
      }
      case 'a': {
        if ((flags & FLAG_IN_NAV) !== 0) {
          details.navigation.navLinks++;
        }
        if ((flags & FLAG_IN_FOOTER) !== 0) {
          details.navigation.footerLinks++;
        }
        break;
      }
    }

    const children = node.children;
    if (children && children.length > 0) {
      let childFlags = flags & ~FLAG_IN_PICTURE;
      if (tag === 'picture') childFlags |= FLAG_IN_PICTURE;
      if (tag === 'label') childFlags |= FLAG_IN_LABEL;
      if (tag === 'header') childFlags |= FLAG_IN_HEADER;
      if (isNav) childFlags |= FLAG_IN_NAV;
      if (isFooter) childFlags |= FLAG_IN_FOOTER;
      if (tag === 'body') childFlags |= FLAG_IN_BODY;
      if (tag === 'script' || tag === 'style' || tag === 'noscript') childFlags |= FLAG_IN_HIDDEN;
      if (isHeroAreaNode) childFlags |= FLAG_IN_HERO;

      for (let i = children.length - 1; i >= 0; i--) {
        nodeStack.push(children[i]);
        flagStack.push(childFlags);
      }
    }
  }

  for (let i = 0; i < pendingInputIds.length; i++) {
    if (labelForIds.has(pendingInputIds[i])) {
      details.accessibility.formLabels.labeled++;
    }
  }

  const firstSectionText = firstSectionNode ? getNodeText(firstSectionNode) : '';
  const heroArea = `${heroTextParts.join('')} ${firstSectionText}`.toLowerCase();
  details.conversion.aboveFoldCta = CTA_KEYWORDS.some((kw) => heroArea.includes(kw));

  return (hasBody ? bodyTextParts : fallbackTextParts).join('');
}

export async function assessWebDesign(
  inputUrl: string,
  options?: AssessorOptions,
): Promise<AssessmentResult<WebDesignDetails>> {
  const url = normalizeUrl(inputUrl);
  const issues: Issue[] = [];
  const recommendations: string[] = [];
  let score = 100;

  const details: WebDesignDetails = {
    mobile: {
      hasViewport: false,
      viewportContent: null,
      responsiveImages: false,
      mediaQueries: false,
      touchFriendly: false,
    },
    performance: {
      loadTimeMs: 0,
      htmlSizeKb: 0,
      inlineStyles: 0,
      inlineScripts: 0,
      externalScripts: 0,
      externalStyles: 0,
      images: 0,
      lazyLoadedImages: 0,
    },
    accessibility: {
      hasLangAttr: false,
      hasSkipLink: false,
      formLabels: { total: 0, labeled: 0 },
      altTexts: { total: 0, withAlt: 0 },
      ariaLandmarks: 0,
      colorContrast: false,
      focusVisible: false,
    },
    conversion: {
      ctaButtons: 0,
      forms: 0,
      aboveFoldCta: false,
      contactInfo: false,
      trustElements: 0,
    },
    visualHierarchy: {
      hasHero: false,
      headingStructure: { h1: 0, h2: 0, h3: 0, h4: 0 },
      whitespace: false,
      readableFonts: false,
      consistentStyling: false,
    },
    navigation: {
      hasMainNav: false,
      navLinks: 0,
      hasFooter: false,
      footerLinks: 0,
      hasBreadcrumbs: false,
      hasSearch: false,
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
    details.performance.loadTimeMs = result.loadTime;
    details.performance.htmlSizeKb = Math.round(html.length / 1024);
    $ = parseHtml(html);
  } catch (error) {
    issues.push({
      severity: 'critical',
      category: 'Accessibility',
      message: `Failed to fetch page: ${formatErrorMessage(error)}`,
      impact: 'Cannot assess web design',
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

  // Single-pass DOM scan for mobile, performance, accessibility, conversion, hierarchy, navigation
  const pageText = scanWebDesignDom(getRootNode($), details);
  const lowerPageText = pageText.toLowerCase();

  // Check for media queries directly in raw HTML (avoids duplicating html string)
  details.mobile.mediaQueries = html.includes('@media');

  // ==================== MOBILE RESPONSIVENESS ====================

  if (!details.mobile.hasViewport) {
    score -= 15;
    issues.push({
      severity: 'critical',
      category: 'Mobile',
      message: 'Missing viewport meta tag',
      impact: 'Site will not display correctly on mobile devices',
    });
    recommendations.push(
      'Add <meta name="viewport" content="width=device-width, initial-scale=1">',
    );
  }

  if (!details.mobile.responsiveImages && details.performance.images > 5) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Mobile',
      message: 'No responsive images (srcset) detected',
      impact: 'Mobile users may download oversized images',
    });
    recommendations.push('Use srcset and sizes attributes for responsive images');
  }

  // ==================== PERFORMANCE ====================

  if (details.performance.loadTimeMs > 3000) {
    score -= 15;
    issues.push({
      severity: 'critical',
      category: 'Performance',
      message: `Slow initial load (${(details.performance.loadTimeMs / 1000).toFixed(2)}s)`,
      impact: 'Users may leave before page loads',
    });
    recommendations.push('Optimize server response time and reduce blocking resources');
  } else if (details.performance.loadTimeMs > 2000) {
    score -= 8;
    issues.push({
      severity: 'warning',
      category: 'Performance',
      message: `Page load could be faster (${(details.performance.loadTimeMs / 1000).toFixed(2)}s)`,
      impact: 'May affect user experience',
    });
    recommendations.push('Consider performance optimizations');
  }

  if (details.performance.inlineStyles > 10) {
    score -= 3;
    issues.push({
      severity: 'info',
      category: 'Performance',
      message: `Many inline styles found (${details.performance.inlineStyles})`,
      impact: 'Harder to maintain and can increase page size',
    });
  }

  if (details.performance.images > 5 && details.performance.lazyLoadedImages === 0) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Performance',
      message: 'No lazy-loaded images detected',
      impact: 'All images load immediately, slowing initial render',
    });
    recommendations.push('Add loading="lazy" to images below the fold');
  }

  // ==================== ACCESSIBILITY ====================

  if (!details.accessibility.hasLangAttr) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Accessibility',
      message: 'Missing lang attribute on <html>',
      impact: 'Screen readers may not use correct pronunciation',
    });
    recommendations.push('Add lang="en" (or appropriate language) to <html> tag');
  }

  if (
    details.accessibility.formLabels.total > 0 &&
    details.accessibility.formLabels.labeled < details.accessibility.formLabels.total
  ) {
    const unlabeled =
      details.accessibility.formLabels.total - details.accessibility.formLabels.labeled;
    score -= Math.min(10, unlabeled * 2);
    issues.push({
      severity: 'warning',
      category: 'Accessibility',
      message: `${unlabeled} form inputs missing labels`,
      impact: 'Screen reader users cannot understand form fields',
    });
    recommendations.push('Add labels to all form inputs');
  }

  if (
    details.accessibility.altTexts.total > 0 &&
    details.accessibility.altTexts.withAlt < details.accessibility.altTexts.total
  ) {
    const missing = details.accessibility.altTexts.total - details.accessibility.altTexts.withAlt;
    const ratio = missing / details.accessibility.altTexts.total;
    score -= Math.min(10, Math.ceil(ratio * 15));
    issues.push({
      severity: ratio > 0.5 ? 'critical' : 'warning',
      category: 'Accessibility',
      message: `${missing} images missing alt text`,
      impact: 'Screen readers cannot describe images',
    });
    recommendations.push('Add descriptive alt text to all images');
  }

  // ==================== CONVERSION ELEMENTS ====================

  if (details.conversion.ctaButtons === 0) {
    score -= 10;
    issues.push({
      severity: 'critical',
      category: 'Conversion',
      message: 'No clear CTA buttons found',
      impact: "Users don't know what action to take",
    });
    recommendations.push('Add prominent call-to-action buttons');
  }

  if (!details.conversion.aboveFoldCta) {
    score -= 8;
    issues.push({
      severity: 'warning',
      category: 'Conversion',
      message: 'No CTA above the fold',
      impact: 'Users may not see conversion opportunity immediately',
    });
    recommendations.push('Add a clear CTA in the hero/header section');
  }

  // Contact info (visible text only, digit-bounded phone match)
  details.conversion.contactInfo =
    PHONE_CONTACT_REGEX.test(pageText) || lowerPageText.includes('contact');

  // Trust elements
  for (let i = 0; i < TRUST_PATTERNS.length; i++) {
    if (lowerPageText.includes(TRUST_PATTERNS[i])) details.conversion.trustElements++;
  }

  if (details.conversion.trustElements === 0) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Conversion',
      message: 'No trust elements detected',
      impact: 'Visitors may not feel confident to convert',
    });
    recommendations.push('Add testimonials, reviews, or trust badges');
  }

  // ==================== VISUAL HIERARCHY ====================

  if (details.visualHierarchy.headingStructure.h1 === 0) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Visual Hierarchy',
      message: 'No H1 heading found',
      impact: 'Unclear page topic and poor accessibility',
    });
    recommendations.push('Add a clear H1 heading');
  } else if (details.visualHierarchy.headingStructure.h1 > 1) {
    score -= 3;
    issues.push({
      severity: 'info',
      category: 'Visual Hierarchy',
      message: `Multiple H1 headings (${details.visualHierarchy.headingStructure.h1})`,
      impact: 'Can confuse page hierarchy',
    });
  }

  // ==================== NAVIGATION ====================

  if (!details.navigation.hasMainNav) {
    score -= 10;
    issues.push({
      severity: 'critical',
      category: 'Navigation',
      message: 'No main navigation found',
      impact: 'Users cannot navigate the site effectively',
    });
    recommendations.push('Add a clear navigation menu');
  }

  if (!details.navigation.hasFooter) {
    score -= 5;
    issues.push({
      severity: 'warning',
      category: 'Navigation',
      message: 'No footer element found',
      impact: 'Missing important links and information',
    });
    recommendations.push('Add a footer with contact info and key links');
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
