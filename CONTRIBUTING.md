# Contributing to BlockAssist

## Process
1. Read `docs/claude.md` first
2. Update `grok_feedback.md` after every commit
3. Use standardized output format
4. All PRs require Adversarial Reviewer approval for high-risk changes
5. CI must be green before merge; contract changes need an Anchor test that runs in CI

## Branching
- `main` = stable
- Feature branches: `feature/<task-id>-<short-name>`

## Code Standards
- Anchor 0.30.1+
- TypeScript strict mode
- 95%+ test coverage