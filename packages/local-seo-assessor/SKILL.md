# Local SEO Assessor

Assess local SEO health of a business website.

## Usage

```bash
local-seo-assessor <url> [options]
```

## Options

- `-n, --business-name <name>` - Business name override for NAP reporting
- `-f, --format <format>` - Output format: `json` (default) or `pretty`
- `-o, --output <file>` - Write results to file

## Examples

```bash
# Basic assessment
local-seo-assessor example.com

# With business name override
local-seo-assessor example.com -n "Acme Plumbing"

# Human-readable output
local-seo-assessor example.com -f pretty
```

## What It Checks

- **NAP (Name, Address, Phone)** - Single-page presence and completeness (US phone/address patterns and structured data)
- **LocalBusiness schema** - Structured data markup
- **Google Maps embed** - Location visualization
- **Local keywords** - City/region mentions, "near me" variations
- **Review platform links** - Google, Yelp, Facebook, etc.
- **Business hours** - Displayed or in schema
- **Contact page** - Accessible from navigation
- **Service areas** - Geographic coverage mentioned

## Output

Returns JSON with score 0-100, issues array, recommendations, and NAP details.
