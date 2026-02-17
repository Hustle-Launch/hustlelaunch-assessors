# HustleLaunch Assessors

A collection of CLI tools for assessing website health across technical SEO, local SEO, marketing, and web design.

## Tools

| Tool | Purpose |
|------|---------|
| `technical-seo-assessor` | Meta tags, robots.txt, sitemap, SSL, structured data, performance |
| `local-seo-assessor` | NAP consistency, local keywords, Google Business signals, reviews |
| `marketing-health-assessor` | Social media, email capture, CTAs, content, analytics |
| `webdesign-assessor` | Mobile responsiveness, accessibility, conversion elements, navigation |

## Installation

```bash
cd ~/Projects/hustlelaunch-assessors
bun install

# Link all tools globally
bun run link-all

# Or link individually:
cd packages/technical-seo-assessor && bun link
cd packages/local-seo-assessor && bun link
cd packages/marketing-health-assessor && bun link
cd packages/webdesign-assessor && bun link
```

## Usage

Each tool accepts a URL or domain and outputs JSON assessment results:

```bash
# Technical SEO assessment
technical-seo-assessor example.com
technical-seo-assessor https://example.com -f pretty

# Local SEO assessment  
local-seo-assessor example.com -n "Business Name"
local-seo-assessor example.com -f pretty -o results.json

# Marketing health assessment
marketing-health-assessor example.com
marketing-health-assessor example.com -f pretty

# Web design assessment
webdesign-assessor example.com
webdesign-assessor example.com -f pretty
```

### Options

| Flag | Description |
|------|-------------|
| `-f, --format <format>` | Output format: `json` (default) or `pretty` |
| `-o, --output <file>` | Write output to file |
| `-n, --business-name <name>` | Business name (local-seo-assessor only) |

## Output Format

All tools output the same structure:

```json
{
  "url": "https://example.com",
  "timestamp": "2024-02-17T14:30:00.000Z",
  "score": 75,
  "grade": "C",
  "issues": [
    {
      "severity": "critical|warning|info",
      "category": "Category Name",
      "message": "Issue description",
      "impact": "Business impact"
    }
  ],
  "recommendations": [
    "Action item 1",
    "Action item 2"
  ],
  "details": {
    // Tool-specific detailed findings
  }
}
```

## Scoring

| Grade | Score Range |
|-------|-------------|
| A | 90-100 |
| B | 80-89 |
| C | 70-79 |
| D | 60-69 |
| F | 0-59 |

Exit code is 0 for passing (score >= 60) and 1 for failing.

## Development

```bash
# Install dependencies
bun install

# Run a tool directly
bun run packages/technical-seo-assessor/src/cli.ts example.com

# Build all tools
bun run build
```

## License

MIT © HustleLaunch
