import {
  AssessmentResult,
  AssessorOptions,
  Issue,
  normalizeUrl,
  fetchPage,
  parseHtml,
  extractVisibleText,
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

  // ==================== MOBILE RESPONSIVENESS ====================

  // Check viewport (case-insensitive name, requires non-empty content)
  const viewportEl = $('meta[name]')
    .toArray()
    .find((el) => ($(el).attr('name') || '').trim().toLowerCase() === 'viewport');
  const viewportContent = viewportEl ? ($(viewportEl).attr('content') || '').trim() : '';
  details.mobile.hasViewport = viewportContent.length > 0;
  details.mobile.viewportContent = viewportContent || null;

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

  // Check for responsive images
  const images = $('img');
  details.performance.images = images.length;
  images.each((_, el) => {
    const $img = $(el);
    if ($img.attr('srcset') || $img.attr('sizes') || $img.parent('picture').length) {
      details.mobile.responsiveImages = true;
    }
    if ($img.attr('loading') === 'lazy') {
      details.performance.lazyLoadedImages++;
    }
  });

  // Check for media queries in styles
  const styleContent = $('style').text() + html;
  details.mobile.mediaQueries = styleContent.includes('@media');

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

  // Check touch-friendly elements
  const buttons = $('button, [role="button"], a.btn, .button');
  details.mobile.touchFriendly = buttons.length > 0;

  // ==================== PERFORMANCE ====================

  details.performance.inlineStyles = $('[style]').length;
  details.performance.inlineScripts = $('script:not([src])').length;
  details.performance.externalScripts = $('script[src]').length;
  details.performance.externalStyles = $('link[rel="stylesheet"]').length;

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

  // Check lazy loading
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

  // Lang attribute (must be non-empty after trimming)
  details.accessibility.hasLangAttr = Boolean($('html').attr('lang')?.trim());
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

  // Skip link
  details.accessibility.hasSkipLink =
    $('a[href="#main"], a[href="#content"], .skip-link, .skip-to-content').length > 0;

  // Form labels (pre-collect label[for] IDs into a Set to avoid CSS selector injection)
  const labelForIds = new Set<string>();
  $('label[for]').each((_, el) => {
    const targetId = $(el).attr('for');
    if (targetId) {
      labelForIds.add(targetId);
    }
  });

  $('input, select, textarea').each((_, el) => {
    const $input = $(el);
    const type = ($input.attr('type') || '').trim().toLowerCase();
    if (NON_LABELED_INPUT_TYPES.has(type)) return;

    details.accessibility.formLabels.total++;
    const id = $input.attr('id');
    const hasForLabel = Boolean(id && labelForIds.has(id));
    const hasWrappedLabel = $input.closest('label').length > 0;
    const hasAriaLabel =
      Boolean($input.attr('aria-label')?.trim()) ||
      Boolean($input.attr('aria-labelledby')?.trim());
    const hasPlaceholder = Boolean($input.attr('placeholder')?.trim());

    if (hasForLabel || hasWrappedLabel || hasAriaLabel || hasPlaceholder) {
      details.accessibility.formLabels.labeled++;
    }
  });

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

  // Alt texts
  images.each((_, el) => {
    details.accessibility.altTexts.total++;
    if ($(el).attr('alt') !== undefined) {
      details.accessibility.altTexts.withAlt++;
    }
  });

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

  // ARIA landmarks
  details.accessibility.ariaLandmarks = $(
    '[role="main"], [role="navigation"], [role="banner"], [role="contentinfo"], main, nav, header, footer',
  ).length;

  // ==================== CONVERSION ELEMENTS ====================

  // CTA buttons
  const ctaKeywords = [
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
  $('button, a.btn, .button, [class*="cta"]').each((_, el) => {
    const text = $(el).text().toLowerCase();
    if (ctaKeywords.some((kw) => text.includes(kw))) {
      details.conversion.ctaButtons++;
    }
  });

  // Forms
  details.conversion.forms = $('form').length;

  // Above fold CTA (standard selectors only, replacing jQuery-only section:first)
  const heroArea = `${$('header, [class*="hero"], [class*="banner"]').text()} ${$('section').first().text()}`.toLowerCase();
  details.conversion.aboveFoldCta = ctaKeywords.some((kw) => heroArea.includes(kw));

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
  const pageText = extractVisibleText($);
  const lowerPageText = pageText.toLowerCase();
  details.conversion.contactInfo =
    PHONE_CONTACT_REGEX.test(pageText) || lowerPageText.includes('contact');

  // Trust elements
  const trustPatterns = [
    'testimonial',
    'review',
    'client',
    'partner',
    'trusted',
    'certified',
    'award',
    'guarantee',
  ];
  trustPatterns.forEach((p) => {
    if (lowerPageText.includes(p)) details.conversion.trustElements++;
  });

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

  details.visualHierarchy.hasHero =
    $('[class*="hero"], [class*="banner"], [class*="jumbotron"]').length > 0 ||
    $('header').find('h1').length > 0;

  details.visualHierarchy.headingStructure = {
    h1: $('h1').length,
    h2: $('h2').length,
    h3: $('h3').length,
    h4: $('h4').length,
  };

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

  const nav = $('nav, [role="navigation"], .nav, .navigation, #nav, #navigation');
  details.navigation.hasMainNav = nav.length > 0;
  details.navigation.navLinks = nav.find('a').length;

  const footer = $('footer, [role="contentinfo"], .footer, #footer');
  details.navigation.hasFooter = footer.length > 0;
  details.navigation.footerLinks = footer.find('a').length;

  details.navigation.hasBreadcrumbs =
    $('[class*="breadcrumb"], [aria-label="breadcrumb"]').length > 0;
  details.navigation.hasSearch =
    $('input[type="search"], [class*="search"], [role="search"]').length > 0;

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
