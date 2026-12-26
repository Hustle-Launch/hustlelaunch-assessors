import { describe, expect, test } from 'bun:test';
import type { FetchLike } from '@hustlelaunch/assessor-shared';
import { assessTechnicalSEO } from '../packages/technical-seo-assessor/src/index';
import { assessLocalSEO } from '../packages/local-seo-assessor/src/index';
import { assessMarketingHealth } from '../packages/marketing-health-assessor/src/index';
import { assessWebDesign } from '../packages/webdesign-assessor/src/index';

function mockRoutes(routes: Record<string, Response | (() => Response)>): FetchLike {
  return async (input) => {
    const key = String(input);
    const match = routes[key];
    if (!match) {
      return new Response('Not Found', { status: 404, statusText: 'Not Found' });
    }
    return typeof match === 'function' ? match() : match.clone();
  };
}

describe('technical-seo-assessor (offline)', () => {
  test('scores a healthy HTTPS page with robots.txt and sitemap.xml as Grade A', async () => {
    const html = `<!doctype html>
      <html lang="en">
        <head>
          <title>Complete Technical SEO Guide for Modern Web Sites</title>
          <meta name="Description" content="A thorough technical SEO guide covering meta descriptions, canonical links, structured data, crawlability, and performance best practices for site owners." />
          <meta name="Viewport" content="width=device-width, initial-scale=1" />
          <link rel="alternate Canonical" href=" https://example.com/ " />
          <meta property="og:title" content="Technical SEO Guide" />
          <meta property="og:description" content="Guide" />
          <script type="application/ld+json; charset=utf-8">[{"@type":["WebSite","Organization"]}]</script>
        </head>
        <body>
          <h1>Technical SEO Guide</h1>
          <img src="/hero.jpg" alt="Site diagram" />
          <a href="/about">About</a>
          <a href="https://www.example.com/docs">Docs</a>
          <a href="#top">Top</a>
          <a href="https://other.org/example.com">External</a>
          <a href="//cdn.other.org/ref">Proto-rel external</a>
          <a href="mailto:hello@example.com">Email</a>
          <a href="tel:+15551234567">Phone</a>
          <a href="javascript:void(0)">JS</a>
        </body>
      </html>`;

    const fetchImpl = mockRoutes({
      'https://example.com': () => new Response(html, { status: 200 }),
      'https://example.com/robots.txt': () =>
        new Response('# Disallow: /secret\nUser-agent: *\nAllow: /\n', { status: 200 }),
      'https://example.com/sitemap.xml': () =>
        new Response(
          '<?xml version="1.0"?><urlset><url><loc>https://example.com/</loc></url><url><loc>https://example.com/about</loc></url></urlset>',
          { status: 200 },
        ),
    });

    const result = await assessTechnicalSEO('example.com', { fetchImpl });
    expect(result.score).toBe(100);
    expect(result.grade).toBe('A');
    expect(result.details.title.present).toBe(true);
    expect(result.details.metaDescription.present).toBe(true);
    expect(result.details.canonicalUrl).toBe('https://example.com/');
    expect(result.details.mobileViewport).toBe(true);
    expect(result.details.structuredData.present).toBe(true);
    expect(result.details.structuredData.types).toEqual(['WebSite', 'Organization']);
    expect(result.details.internalLinks).toBe(3);
    expect(result.details.externalLinks).toBe(2);
    expect(result.details.robotsTxt.present).toBe(true);
    expect(result.details.robotsTxt.issues).toEqual([]);
    expect(result.details.sitemap).toEqual({
      present: true,
      url: 'https://example.com/sitemap.xml',
      entriesCount: 2,
    });
  });

  test('ignores <svg><title>, falls through SPA soft-404 sitemap.xml to sitemap_index.xml, and catches HTTPS->HTTP downgrade', async () => {
    const html = `<!doctype html>
      <html>
        <head>
          <script type="application/ld+json">null</script>
          <script type="application/ld+json">{bad json</script>
        </head>
        <body>
          <svg><title>Icon Title</title></svg>
          <h1>   </h1>
        </body>
      </html>`;

    const fetchImpl = mockRoutes({
      'https://example.com/sub/page': () =>
        new Response('', { status: 302, headers: { location: 'http://example.com/sub/page' } }),
      'http://example.com/sub/page': () => new Response(html, { status: 200 }),
      'http://example.com/robots.txt': () =>
        new Response('User-agent: *\nDisallow: /admin\n', { status: 200 }),
      'http://example.com/sitemap.xml': () =>
        new Response('<!doctype html><html><body>SPA 404</body></html>', { status: 200 }),
      'http://example.com/sitemap_index.xml': () =>
        new Response(
          '<sitemapindex><sitemap><loc>http://example.com/s1.xml</loc></sitemap></sitemapindex>',
          { status: 200 },
        ),
    });

    const result = await assessTechnicalSEO('https://example.com/sub/page', { fetchImpl });
    expect(result.url).toBe('http://example.com/sub/page');
    expect(result.details.ssl.secure).toBe(false);
    expect(result.details.title.present).toBe(false);
    expect(result.details.h1Tags.count).toBe(0);
    expect(result.details.structuredData.present).toBe(false);
    expect(result.details.robotsTxt.url).toBe('http://example.com/robots.txt');
    expect(result.details.robotsTxt.issues).toContain('Blocking some paths');
    expect(result.details.sitemap).toEqual({
      present: true,
      url: 'http://example.com/sitemap_index.xml',
      entriesCount: 1,
    });
  });

  test('returns score 0 Grade F cleanly on HTTP 500 or network failure', async () => {
    const errFetch: FetchLike = async () => new Response('error', { status: 500, statusText: 'Server Error' });
    const res = await assessTechnicalSEO('https://example.com', { fetchImpl: errFetch });
    expect(res.score).toBe(0);
    expect(res.grade).toBe('F');
    expect(res.issues[0]?.message).toBe('Failed to fetch page: HTTP 500 Server Error');
  });

  test('detects top-level <title> when <head> tag is omitted while still ignoring <svg><title>', async () => {
    const html = `<html><title>Implicit Head Document Title for SEO Test</title><body><svg><title>Icon</title></svg><h1>Hi</h1></body></html>`;
    const res = await assessTechnicalSEO('https://example.com', {
      fetchImpl: mockRoutes({
        'https://example.com': () => new Response(html, { status: 200 }),
      }),
    });
    expect(res.details.title).toEqual({
      present: true,
      length: 41,
      value: 'Implicit Head Document Title for SEO Test',
    });
  });
});

describe('local-seo-assessor (offline)', () => {
  test('scores a complete local business page as Grade A', async () => {
    const html = `<!doctype html>
      <html>
        <head>
          <title>Acme Plumbing | Austin</title>
          <script type="application/ld+json">
            {"@type":"LocalBusiness","name":"Acme Plumbing","openingHours":"Mo-Fr 08:00-17:00"}
          </script>
        </head>
        <body>
          <h1>Local Plumbing Serving Our City &amp; Neighborhood</h1>
          <p>Visit us at 123 Main St, Austin, TX 78701 or call (512) 555-0199.</p>
          <p>Proudly serving our local community and nearby service area.</p>
          <iframe src="https://maps.google.com/maps?q=Austin"></iframe>
          <a href="https://business.google.com/acme">Google Reviews</a>
          <a href="https://www.yelp.com/biz/acme">Yelp</a>
          <a href="/reach-out">contact us</a>
        </body>
      </html>`;

    const result = await assessLocalSEO('https://acme.example.com', {
      fetchImpl: async () => new Response(html, { status: 200 }),
    });
    expect(result.score).toBe(100);
    expect(result.grade).toBe('A');
    expect(result.details.businessName).toBe('Acme Plumbing');
    expect(result.details.phone.values).toEqual(['(512) 555-0199']);
    expect(result.details.address.found).toBe(true);
    expect(result.details.address.value).toContain('123 Main St, Austin, TX 78701');
    expect(result.details.reviewPlatformLinks).toEqual(['Google', 'Yelp']);
    expect(result.details.contactPage).toBe(true);
    expect(result.details.hoursOfOperation).toBe(true);
    expect(result.details.napConsistency.score).toBe(100);
  });

  test('avoids false positives on hours, scripts, phone digit boundaries, review hostnames, and ADDRESS_REGEX ReDoS', async () => {
    const adversarialText = `123 Main St ${'word '.repeat(5000)} in 12345`;
    const html = `<!doctype html>
      <html>
        <head><title>Open-Source Team</title></head>
        <body>
          <script>const trackingId = "123456789012"; const local = "near me"; const phone = "555-123-4567";</script>
          <p>Our team builds open-source templates and example software.</p>
          <p>Order reference 123456789012345 is not a phone.</p>
          <p>${adversarialText}</p>
          <a href="https://notyelp.com/reviews">Fake Yelp</a>
        </body>
      </html>`;

    const start = Date.now();
    const result = await assessLocalSEO('https://example.com', {
      businessName: 'Custom Override Co',
      fetchImpl: async () => new Response(html, { status: 200 }),
    });
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(200);
    expect(result.details.businessName).toBe('Custom Override Co');
    expect(result.details.phone.found).toBe(false);
    expect(result.details.address.found).toBe(false);
    expect(result.details.hoursOfOperation).toBe(false);
    expect(result.details.reviewPlatformLinks).toEqual([]);
    expect(result.details.contactPage).toBe(false);
  });

  test('handles empty HTML and network errors cleanly', async () => {
    const emptyRes = await assessLocalSEO('https://example.com', {
      fetchImpl: async () => new Response('', { status: 200 }),
    });
    expect(emptyRes.score).toBeLessThan(60);

    const errRes = await assessLocalSEO('https://example.com', {
      fetchImpl: async () => {
        throw new Error('DNS lookup failed');
      },
    });
    expect(errRes.score).toBe(0);
    expect(errRes.issues[0]?.message).toBe('Failed to fetch page: DNS lookup failed');
  });
});

describe('marketing-health-assessor (offline)', () => {
  test('scores a complete marketing page as Grade A and resolves relative blog URLs', async () => {
    const html = `<!doctype html>
      <html>
        <head>
          <script src="https://www.googletagmanager.com/gtag/js?id=G-TEST"></script>
        </head>
        <body>
          <header><nav><a href="/">Home</a><a href="Blog">Read Blog</a></nav></header>
          <section class="hero">
            <h1>Grow Faster</h1>
            <a class="cta" href="/signup">Get Started</a>
          </section>
          <form><input type="email" name="email" /><button>Subscribe to Newsletter</button></form>
          <p>Download our free guide and read customer testimonials (5 star rating).</p>
          <footer>
            <a href="https://facebook.com/brand">FB</a>
            <a href="https://x.com/brand">X</a>
            <a href="https://linkedin.com/company/brand">LI</a>
          </footer>
        </body>
      </html>`;

    const result = await assessMarketingHealth('https://example.com/app/', {
      fetchImpl: async () => new Response(html, { status: 200 }),
    });
    expect(result.score).toBe(100);
    expect(result.grade).toBe('A');
    expect(result.details.ctas.aboveFold).toBe(true);
    expect(result.details.content.hasBlog).toBe(true);
    expect(result.details.content.blogUrl).toBe('https://example.com/app/Blog');
    expect(result.details.socialMedia.platforms).toEqual(['Facebook', 'Twitter/X', 'LinkedIn']);
    expect(result.details.analytics.googleAnalytics).toBe(true);
  });

  test('handles empty/whitespace wordCount accurately and avoids wix.com->X and #newsletter->blog false positives', async () => {
    const emptyRes = await assessMarketingHealth('https://example.com', {
      fetchImpl: async () => new Response('', { status: 200 }),
    });
    expect(emptyRes.details.content.wordCount).toBe(0);

    const paddedHtml = `<html><body>
      <script>const ignored = "one two three four";</script>
      <style>.x { content: "five six"; }</style>
      <p>  hello   world  </p>
    </body></html>`;
    const paddedRes = await assessMarketingHealth('https://example.com', {
      fetchImpl: async () => new Response(paddedHtml, { status: 200 }),
    });
    expect(paddedRes.details.content.wordCount).toBe(2);

    const html = `<html><body>
      <a href="https://www.wix.com/site">Built with Wix</a>
      <a href="https://dropbox.com/file">Dropbox</a>
      <a href="#newsletter">Join newsletter</a>
      <a href="mailto:blog@example.com">Email blog</a>
    </body></html>`;

    const res = await assessMarketingHealth('https://example.com', {
      fetchImpl: async () => new Response(html, { status: 200 }),
    });
    expect(res.details.socialMedia.platforms).toEqual([]);
    expect(res.details.content.hasBlog).toBe(false);
    expect(res.details.content.blogUrl).toBeNull();
  });
});

describe('webdesign-assessor (offline)', () => {
  test('scores an accessible responsive page as Grade A and survives hostile input IDs', async () => {
    const html = `<!doctype html>
      <html lang="en">
        <head>
          <meta name="Viewport" content="width=device-width, initial-scale=1" />
          <style>@media (max-width: 768px) { body { font-size: 16px; } }</style>
        </head>
        <body>
          <a class="skip-link" href="#main">Skip to content</a>
          <header><nav><a href="/">Home</a><a href="/contact">Contact</a></nav></header>
          <section>
            <h1>Modern Design</h1>
            <button>Get Started</button>
          </section>
          <main id="main">
            <img src="/hero.jpg" srcset="/hero-2x.jpg 2x" loading="lazy" alt="Hero visual" />
            <form>
              <label for='bad"id[0]:\\test'>Name</label>
              <input id='bad"id[0]:\\test' type="text" />
              <label>Email <input type="email" /></label>
              <input type="reset" value="Reset" />
              <input type="image" src="/go.png" alt="Go" />
            </form>
            <p>Trusted by customers with 5-star reviews.</p>
          </main>
          <footer><a href="/privacy">Privacy</a></footer>
        </body>
      </html>`;

    const result = await assessWebDesign('https://example.com', {
      fetchImpl: async () => new Response(html, { status: 200 }),
    });
    expect(result.score).toBe(100);
    expect(result.grade).toBe('A');
    expect(result.details.mobile.hasViewport).toBe(true);
    expect(result.details.accessibility.hasLangAttr).toBe(true);
    expect(result.details.accessibility.formLabels).toEqual({ total: 2, labeled: 2 });
    expect(result.details.conversion.aboveFoldCta).toBe(true);
    expect(result.details.navigation.hasMainNav).toBe(true);
    expect(result.details.navigation.hasFooter).toBe(true);
  });

  test('flags empty viewport content, whitespace lang, and missing elements without crashing on empty HTML', async () => {
    const html = `<html lang="   "><head><meta name="viewport" content="   " /></head><body><input type="text" /></body></html>`;
    const res = await assessWebDesign('https://example.com', {
      fetchImpl: async () => new Response(html, { status: 200 }),
    });
    expect(res.details.mobile.hasViewport).toBe(false);
    expect(res.details.accessibility.hasLangAttr).toBe(false);
    expect(res.details.accessibility.formLabels).toEqual({ total: 1, labeled: 0 });
    expect(res.score).toBeLessThan(60);

    const emptyRes = await assessWebDesign('https://example.com', {
      fetchImpl: async () => new Response('', { status: 200 }),
    });
    expect(emptyRes.score).toBeLessThan(60);
  });
});
