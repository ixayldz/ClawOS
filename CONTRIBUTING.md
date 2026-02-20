# Contributing

## Local Setup

1. Install Node.js 22 and pnpm 10.
2. Install dependencies:
   - `pnpm install --frozen-lockfile`
3. Run development mode:
   - `pnpm dev`

## Quality Gates

Before opening a PR, run:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:security`

## Commit Guidelines

- Keep commits focused and small.
- Add or update tests for behavior changes.
- Update docs for API/operational changes.

## Pull Request Checklist

- Problem and solution are clearly described.
- Security impact is documented.
- Backward compatibility impact is documented.
- CI is green.
