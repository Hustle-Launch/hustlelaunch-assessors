#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

fail() {
  echo "ci-local FAIL: $*" >&2
  exit 1
}

echo "==> Checking required tools (fail-closed)"
command -v bun >/dev/null 2>&1 || fail "bun is not installed on PATH"
command -v gitleaks >/dev/null 2>&1 || fail "gitleaks is not installed on PATH"
command -v git >/dev/null 2>&1 || fail "git is not installed on PATH"

if [ ! -x "./node_modules/.bin/tsc" ]; then
  fail "local TypeScript compiler missing (./node_modules/.bin/tsc); run 'bun install --frozen-lockfile'"
fi

echo "==> Checking standing-rules guards"
if [ -e ".github/workflows" ] || [ -n "$(git ls-files .github/workflows)" ]; then
  fail ".github/workflows is forbidden (use local CI only)"
fi

if [ -n "${GITLEAKS_CONFIG:-}" ] || [ -n "${GITLEAKS_CONFIG_TOML:-}" ]; then
  fail "GITLEAKS_CONFIG / GITLEAKS_CONFIG_TOML overrides are forbidden"
fi
unset GITLEAKS_CONFIG GITLEAKS_CONFIG_TOML

OVERRIDE_FILES="$(find . \( -path './.git' -o -name 'node_modules' \) -prune -o \( -name '.gitleaks.toml' -o -name '.gitleaksignore' \) -print)"
if [ -n "$OVERRIDE_FILES" ]; then
  fail "gitleaks override files are forbidden: $OVERRIDE_FILES"
fi

if grep -rnE '\bBun\.' packages/*/src/ >/dev/null 2>&1; then
  fail "Bun.* runtime calls found in packages/*/src/ (breaks --target node compatibility)"
fi

echo "==> Running TypeScript typecheck"
./node_modules/.bin/tsc --noEmit

echo "==> Running offline unit tests (bun test)"
bun test

echo "==> Running fail-closed gitleaks (history)"
gitleaks git --no-banner --redact --ignore-gitleaks-allow

echo "==> Running fail-closed gitleaks (staged)"
gitleaks git --staged --no-banner --redact --ignore-gitleaks-allow

echo "==> Running fail-closed gitleaks (working tree, non-ignored files)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

while IFS= read -r -d '' file; do
  if [ -f "$file" ] && [ ! -L "$file" ]; then
    mkdir -p "$TMP_DIR/$(dirname "$file")"
    cp -- "$file" "$TMP_DIR/$file"
  fi
done < <(git ls-files -z --cached --others --exclude-standard)

gitleaks dir --no-banner --redact --ignore-gitleaks-allow "$TMP_DIR"

echo "ci-local PASS: typecheck, offline tests, standing-rules guards, and gitleaks all succeeded."
