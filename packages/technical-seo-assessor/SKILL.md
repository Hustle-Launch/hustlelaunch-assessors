# Technical SEO Assessor

Assess technical SEO health of a website.

## Usage

```bash
technical-seo-assessor <url> [options]
```

## Options

- `-f, --format <format>` - Output format: `json` (default) or `pretty`
- `-o, --output <file>` - Write results to file

## Examples

```bash
# Basic assessment
technical-seo-assessor example.com

# Human-readable output
technical-seo-assessor example.com -f pretty

# Save to file
technical-seo-assessor example.com -o report.json
```

## What It Checks

- **Title tag** - Present, length (30-60 chars optimal)
- **Meta description** - Present, length (120-160 chars optimal)
- **H1 tags** - Present, count (should be exactly 1)
- **Canonical URL** - Specified to prevent duplicates
- **Mobile viewport** - Meta tag present
- **SSL/HTTPS** - Secure connection
- **Images** - Alt text presence
- **Structured data** - JSON-LD schema markup
- **Open Graph** - Social sharing tags
- **robots.txt** - Present and configured
- **sitemap.xml** - Present and accessible
- **Page load time** - Under 3s recommended

## Output

Returns JSON with score 0-100, issues array, recommendations, and detailed findings.
