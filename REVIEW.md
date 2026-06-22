# FALLOW REVIEW

## HEALTH

## Vital Signs

| Metric | Value |
|:-------|------:|
| Total LOC | 1731 |
| Avg Cyclomatic | 4.9 |
| P90 Cyclomatic | 9 |
| Dead Files | 0.0% |
| Dead Exports | 0.0% |
| Maintainability (avg) | 93.2 |
| Circular Deps | 0 |
| Unused Deps | 0 |

## Fallow: 14 high complexity functions

| File | Function | Severity | Cyclomatic | Cognitive | CRAP | Lines |
|:-----|:---------|:---------|:-----------|:----------|:-----|:------|
| `packages/technical-seo-assessor/src/index.ts:29` | `assessTechnicalSEO` | critical | 35 **!** | 40 **!** | 1260.0 **!** | 356 |
| `packages/local-seo-assessor/src/index.ts:34` | `assessLocalSEO` | critical | 30 **!** | 29 **!** | 930.0 **!** | 248 |
| `packages/webdesign-assessor/src/index.ts:61` | `assessWebDesign` | critical | 26 **!** | 26 **!** | 702.0 **!** | 397 |
| `packages/marketing-health-assessor/src/index.ts:69` | `assessMarketingHealth` | critical | 22 **!** | 18 **!** | 506.0 **!** | 299 |
| `packages/webdesign-assessor/src/index.ts:263` | `<arrow>` | high | 9 | 6 | 90.0 **!** | 15 |
| `packages/shared/src/index.ts:68` | `formatOutput` | high | 7 | 12 | 56.0 **!** | 35 |
| `packages/technical-seo-assessor/src/index.ts:240` | `<arrow>` | high | 7 | 5 | 56.0 **!** | 8 |
| `packages/local-seo-assessor/src/index.ts:130` | `<arrow>` | high | 7 | 5 | 56.0 **!** | 9 |
| `packages/marketing-health-assessor/src/index.ts:184` | `<arrow>` | high | 7 | 6 | 56.0 **!** | 11 |
| `packages/webdesign-assessor/src/index.ts:166` | `<arrow>` | moderate | 5 | 3 | 30.0 **!** | 9 |
| `packages/shared/src/index.ts:20` | `calculateGrade` | moderate | 5 | 4 | 30.0 **!** | 7 |
| `packages/technical-seo-assessor/src/index.ts:251` | `<arrow>` | moderate | 5 | 4 | 30.0 **!** | 8 |
| `packages/local-seo-assessor/src/index.ts:194` | `<arrow>` | moderate | 5 | 7 | 30.0 **!** | 10 |
| `packages/marketing-health-assessor/src/index.ts:146` | `<arrow>` | moderate | 5 | 7 | 30.0 **!** | 11 |

**9** files, **49** functions analyzed (thresholds: cyclomatic > 20, cognitive > 15, CRAP >= 30.0)



## AUDIT


Audit scope: 6 changed files vs main (e9e3367..HEAD)
✓ No issues in 6 changed files (0.22s)


## DEAD

## Fallow: no issues found



## DUPLICATION

note: hid 4 clone groups below minOccurrences=3 (lower --min-occurrences to see them)
## Fallow: 2 clone groups found (13.6% duplication)

### Duplicates

**Clone group 1** (8 lines, 3 instances)

- `packages/marketing-health-assessor/src/cli.ts:8-15`
- `packages/technical-seo-assessor/src/cli.ts:8-15`
- `packages/webdesign-assessor/src/cli.ts:8-15`

**Clone group 2** (18 lines, 3 instances)

- `packages/marketing-health-assessor/src/cli.ts:15-32`
- `packages/technical-seo-assessor/src/cli.ts:15-32`
- `packages/webdesign-assessor/src/cli.ts:15-32`

### Clone Families

**Family 1** (2 groups, 26 lines across `packages/marketing-health-assessor/src/cli.ts`, `packages/technical-seo-assessor/src/cli.ts`, `packages/webdesign-assessor/src/cli.ts`)

- Extract shared function (18 lines) from cli.ts, cli.ts, cli.ts (~36 lines saved)
- Extract shared function (8 lines) from cli.ts, cli.ts, cli.ts (~16 lines saved)

**Summary:** 234 duplicated lines (13.6%) across 8 files



## DOCSTRINGS

### Docstring Coverage

- Status: fail
- Coverage: 0.00%
- Documented symbols: 0/17
- Missing docstrings: 17

