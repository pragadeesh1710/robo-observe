#!/usr/bin/env bash
set -euo pipefail

echo "=== 1. TypeScript Validation ==="
npm run lint

echo "=== 2. Frontend Automated Tests (Vitest) ==="
npm test

echo "=== 3. Frontend Production Build ==="
npm run build

echo "=== All checks completed successfully! ==="
