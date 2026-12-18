# HustleLaunch Assessors

A collection of manual single-site CLI tools for auditing website health across technical SEO, local SEO, marketing, and web design.

Each tool performs lightweight, static HTML heuristics on a single `http:` or `https:` URL (no headless browser or client-side JavaScript execution). Only `technical-seo-assessor` makes secondary requests to `/robots.txt` and `/sitemap.xml` (or `/sitemap_index.xml`) on the target site.

## Tools

| Tool | Purpose |
|------|---------|
| `technical-seo-assessor` | Meta tags, robots.txt, sitemap, SSL, structured data, performance |
| `local-seo-assessor` | Single-page NAP presence, local keywords, Google Maps/review signals, hours |
| `marketing-health-assessor` | Social media, email capture, CTAs, content, analytics, trust signals |
| `webdesign-assessor` | Mobile responsiveness, accessibility, conversion elements, navigation |

## Prerequisites

- [Bun](https://bun.sh/) `>= 1.0`
- [gitleaks](https://github.com/gitleaks/gitleaks) (for `./scripts/ci-local.sh`)

## Installation

```bash
git clone https://github.com/Hustle-Launch/hustlelaunch-assessors.git
cd hustlelaunch-assessors
bun install --frozen-lockfile
```

You can run any tool directly from the repository without global linking:

```bash
bun run packages/technical-seo-assessor/src/cli.ts example.com
```

### Optional Global Linking

If you prefer invoking the binaries directly on your `PATH`:

```bash
# Link all tools globally
bun run link-all

# Or link individually:
cd packages/technical-seo-assessor && bun link
cd packages/local-seo-assessor && bun link
cd packages/marketing-health-assessor && bun link
cd packages/webdesign-assessor && bun link
```

## Usage

Each tool accepts a single URL or domain (`http:` / `https:` only) and outputs JSON or formatted text assessment results:

```bash
# Technical SEO assessment
bun run packages/technical-seo-assessor/src/cli.ts example.com
bun run packages/technical-seo-assessor/src/cli.ts https://example.com -f pretty

# Local SEO assessment
bun run packages/local-seo-assessor/src/cli.ts example.com -n "Business Name"
bun run packages/local-seo-assessor/src/cli.ts example.com -f pretty -o results.json

# Marketing health assessment
bun run packages/marketing-health-assessor/src/cli.ts example.com
bun run packages/marketing-health-assessor/src/cli.ts example.com -f pretty

# Web design assessment
bun run packages/webdesign-assessor/src/cli.ts example.com
bun run packages/webdesign-assessor/src/cli.ts example.com -f pretty
```

### Options

| Flag | Description |
|------|-------------|
| `-f, --format <format>` | Output format: `json` (default) or `pretty` |
| `-o, --output <file>` | Write output to file |
| `-n, --business-name <name>` | Business name override for NAP reporting (`local-seo-assessor` only) |
| `-V, --version` | Display version |
| `-h, --help` | Display help |

## Output Format

All tools output the same structure:

```json
{
  "url": "https://example.com",
  "timestamp": "2026-02-17T14:30:00.000Z",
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
    "//": "Tool-specific detailed findings"
  }
}
```

## Scoring & Exit Codes

| Grade | Score Range |
|-------|-------------|
| A | 90-100 |
| B | 80-89 |
| C | 70-79 |
| D | 60-69 |
| F | 0-59 |

- Exit code `0`: passing assessment (`score >= 60`)
- Exit code `1`: failing assessment (`score < 60`), fetch failure, or invalid CLI input

## Development & Local Checks

```bash
# Install dependencies
bun install --frozen-lockfile

# Typecheck workspace
bun run typecheck

# Run offline unit tests (no outbound network calls)
bun test

# Run full fail-closed local CI (typecheck, offline tests, gitleaks)
./scripts/ci-local.sh

# Build standalone Node-targeted CLI bundles (optional)
bun run build
```

## License

MIT © HustleLaunch — see [LICENSE](./LICENSE).
