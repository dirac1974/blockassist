# BlockAssist Documentation Index

This is the in-repo documentation root. Every doc lives under `docs/<topic>/`. The repo root holds only top-level project files (`README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `BRANCH_PROTECTION.md`, `ISSUES.md`, `grok_feedback.md`).

## Reading order for new contributors

1. `docs/claude.md` — core rules for all agents (there is no root `CLAUDE.md`).
2. `docs/ROADMAP.md` — canonical phases, exit criteria, open owner decisions.
3. `docs/status/HANDOFF.md` — where the work was paused and how to go on; then `docs/status/PROJECT_STATUS.md` — current status.
4. `docs/rides/SPEC.md` and `docs/rides/FEATURES.md` — the ride app: how it behaves, and what was added, removed and left out.
5. `AGENTS.md` (repo root) — team roles.
6. `docs/decisions/DECISIONS.md` — what has been decided and why.
7. `docs/adversarial/v2.1-review.md` — open risks and halt items.
8. The topic doc that matches your task.

## Topic index

| Path | Purpose | Owner |
|---|---|---|
| `docs/rides/SPEC.md` | Binding specification of the ride app. | PM |
| `docs/rides/FEATURES.md` | Features added, kept, removed and missing, with reasons. | PM |
| `docs/rides/TOWN.md` | The app on the real programs on one computer: how it works, what it proves and what it does not. | PM |
| `docs/architecture/rides.md` | The `rides` program: states, clocks, money, trust limits, tests. | Lead Smart Contract Engineer |
| `docs/architecture/jury.md` | The `jury` program (draft): random draw from lists with two signatures, sealed votes on a disputed ride, trust limits, tests. | Lead Smart Contract Engineer |
| `docs/architecture/staged-disputes.md` | Disputes staged to keep reviewers busy: what could be done, why six claims at once were chosen, and what that does not solve. | Lead Smart Contract Engineer |
| `docs/architecture/safety-hold.md` | What happens to the fare after a safety report: the decision, its reasons and the open questions. | PM |
| `docs/rides/neighbor-pay.md` | Proposal, not approved: paying the neighbors who decide. | PM |
| `docs/rides/debate/` | The five analysts' papers behind the ride direction. | PM |
| `docs/ROADMAP.md` | Canonical roadmap: phases 0–9, exit criteria, open owner decisions. | PM |
| `docs/status/PROJECT_STATUS.md` | Living status and milestone checklist. | PM |
| `docs/status/HANDOFF.md` | Where the work was paused, the order of the open pull requests, what is unfinished, and how to go on. | PM |
| `docs/review/` | Dated project reviews with ranked findings. | PM |
| `docs/decisions/DECISIONS.md` | Append-only decision log. | PM (writer), all agents (proposers) |
| `docs/adversarial/v2.1-review.md` | Adversarial review with halt items. | Adversarial Reviewer |
| `docs/security/threat-model.md` | STRIDE threat model. | Security Lead |
| `docs/legal/COMPLIANCE_GATE.md` | Milestone-gated legal checklist. | Legal & Compliance Lead |
| `docs/alternatives/no-token-spec.md` | No-token model (chosen for the pilot, 2026-12-13). | Tokenomics + Legal |
| `docs/tokenomics/model.md` | Token-track economics (halted, ADV-F-006). | Tokenomics Engineer |
| `docs/architecture/v2-architecture.md` | High-level architecture. | Lead Smart Contract Engineer |
| `docs/testing/verification-criteria.md` | Audit, coverage, formal-verification bars. | QA Lead + Security Lead |
| `docs/spec/` | Full product/economic spec, investor one-pager, token schedule (moved from the old `documents/`). | PM + Tokenomics |
| `docs/sprint-0/` | Sprint-0 task records (ADV-001, LEGAL-001). | PM |
| `docs/templates/` | Templates for the above. | Project Manager |

## Templates

When you write a new entry, start from the matching template:

- `docs/templates/decision-record.md` — DECISIONS.md entries
- `docs/templates/adversarial-finding.md` — adversarial findings
- `docs/templates/threat-model-entry.md` — threat-model entries (STRIDE and cross-cutting)
- `docs/templates/grok-feedback-entry.md` — `grok_feedback.md` entries (required after every commit)

## Conventions

- Markdown only. No HTML except in tables.
- Cross-reference with `file:line` for code (`background_bot.py:142` style; for this repo: `contracts/programs/escrow/src/lib.rs:42`).
- Cross-reference docs by path: `` `docs/security/threat-model.md` ``.
- Headings are sentence case.
- Dates are ISO-8601 (YYYY-MM-DD).
- Every doc has an Owner.

## Maintenance

Out-of-date doc = silent risk. If you touch a topic whose doc is stale, update it inline or add it to `ISSUES.md`.
