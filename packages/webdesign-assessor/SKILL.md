# Web Design Assessor

Assess web design, UX, and accessibility of a website.

## Usage

```bash
webdesign-assessor <url> [options]
```

## Options

- `-f, --format <format>` - Output format: `json` (default) or `pretty`
- `-o, --output <file>` - Write results to file

## Examples

```bash
# Basic assessment
webdesign-assessor example.com

# Human-readable output
webdesign-assessor example.com -f pretty

# Save to file
webdesign-assessor example.com -o design-report.json
```

## What It Checks

### Mobile Responsiveness
- Viewport meta tag
- Responsive images (srcset)
- Media queries
- Touch-friendly elements

### Performance
- Page load time
- Inline styles/scripts count
- Lazy-loaded images
- Resource counts

### Accessibility
- Lang attribute
- Skip links
- Form labels
- Image alt texts
- ARIA landmarks

### Conversion Elements
- CTA buttons
- Forms
- Above-fold CTA
- Trust elements

### Visual Hierarchy
- Hero section
- Heading structure (H1-H4)
- Consistent styling

### Navigation
- Main nav presence
- Footer
- Breadcrumbs
- Search functionality

## Output

Returns JSON with score 0-100, issues array, recommendations, and detailed design metrics.
