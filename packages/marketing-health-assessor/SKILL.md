# Marketing Health Assessor

Assess marketing health and lead generation of a website.

## Usage

```bash
marketing-health-assessor <url> [options]
```

## Options

- `-f, --format <format>` - Output format: `json` (default) or `pretty`
- `-o, --output <file>` - Write results to file

## Examples

```bash
# Basic assessment
marketing-health-assessor example.com

# Human-readable output
marketing-health-assessor example.com -f pretty

# Save to file
marketing-health-assessor example.com -o marketing-report.json
```

## What It Checks

- **Social media presence** - Links to Facebook, Twitter/X, Instagram, LinkedIn, YouTube, TikTok, Pinterest, Threads
- **Share buttons** - Social sharing functionality
- **Email capture** - Newsletter signup forms, lead magnets
- **CTAs** - Call-to-action buttons, above-fold placement
- **Blog/Content** - Blog presence for content marketing
- **Analytics** - Google Analytics, Facebook Pixel, other tracking
- **Trust elements** - Testimonials, reviews, press/partner mentions
- **Conversion elements** - Free trial, pricing, demo, consultation offers

## Output

Returns JSON with score 0-100, issues array, recommendations, and detailed marketing findings.
