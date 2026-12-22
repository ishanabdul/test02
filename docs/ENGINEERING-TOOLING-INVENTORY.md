# Engineering Tooling Inventory

_Inspected 2026-12-12 in the Claude Code cloud session. Each entry is based on the
skill's actual `SKILL.md` / plugin manifest, not its name._

Install locations (container):
- User skills: `~/.claude/skills/` (incl. `synced/<org>/…` — Anthropic-provided skills synced from the account)
- Plugins: `~/.claude/plugins/synced/<org>/…` (`skills`, `taste-skill`, `logo-generator`, `cowork-plugin-management`)
- MCP connectors: configured on the account (not files in the repo)

## 1. Design & UI skills

| Skill | Source | What it actually does | Hooks / scripts / network | Relevance | Decision |
|---|---|---|---|---|---|
| **taste-skill** (`design-taste-frontend` 2.5.1) | Account upload (plugin) | Builds *marketing/company websites*: hero entrances, "dealt moments", photography, copy linting. Ships a **Stop hook** (`gate.mjs`) that runs headless-Chrome checks and can block finishing while FAILs remain. | Stop hook (local node script, only active when `.taste-skill/build.json` exists); `icons.mjs` fetches from cdn.jsdelivr.net. No secret access seen. | **Low for the ERP app.** Its required hero-entrance/moment rules contradict an operational ERP UI (master prompt §7.2 "no unnecessary animations"). Its copy-lint is useful. | Do **not** arm its gate on ERP screens. May be used for a future public marketing page only. |
| **ui-ux-pro-max** | Account upload (`skills` plugin, claudekit) | Local searchable database of styles, palettes, font pairings, UX guidelines and per-stack advice (incl. Next.js, shadcn/ui). | Local Python search scripts. | Medium — reference for UX guidelines and accessibility checks. | Consult only; it does not own design decisions. |
| **design-system** (claudekit) | Account upload | Three-layer token architecture (primitive → semantic → component), token validators, slide generation. | Local scripts (`validate-tokens.cjs`, `html-token-validator.py`). | **High** for token structure. | Use its token-layer method; validators may be run on `design/`. |
| **ui-styling** (claudekit) | Account upload | shadcn/ui + Radix + Tailwind patterns. | Local scripts (`shadcn_add.py`). | **High** for Phase 2/4 implementation in Next.js. | Use during component implementation. |
| **design** (claudekit) | Account upload | Logos, CIP, banners, icons via Gemini image generation. | Calls external image APIs (needs keys). | Low. | Not used. |
| **brand**, **banner-design**, **slides** (claudekit) | Account upload | Brand voice/assets; social banners; HTML decks. | Local scripts. | Low (slides possibly for client presentations). | Not used for the product. |
| **logo-generator** | Account upload | SVG logo concepts + showcase images (Gemini). | External image generation. | Low — Red Belt already has a brand; no new logo should be invented. | Not used. |
| **ig-*** (14 skills) | Account upload | Instagram content (reels, captions, DMs…). | Local Python tools. | None. | Not used. |
| **Impeccable** | — | **Not installed** in this environment (not found in any skills/plugins directory). | — | Requested by owner. | Owner action: install it in their Claude Code if desired; it will then be inventoried. Until then, the project skill `redbelt-ui-ux` is the single design authority. |
| **Higgsfield** | MCP connector (not a skill) | Image/video/audio generation, websites, ads. | Remote service; consumes paid credits. | Very low — §7.1 says avoid decorative artwork in an enterprise app. | Not used unless the owner requests a specific visual asset (e.g. login illustration). No credits spent. |

**Single design authority:** to avoid conflicting design instructions, the project
skill `.claude/skills/redbelt-ui-ux` + `design/` tokens own all visual decisions.
Other design skills may be consulted, never followed where they conflict.

## 2. Document & data skills (Anthropic, synced)

| Skill | Relevance | Use |
|---|---|---|
| `xlsx` | **High** — Excel import/export and migration (Phase 9) | Inspect client workbooks; generate mapping templates |
| `pdf` | Medium — payslips, invoices, receipts | Reference for PDF generation checks |
| `docx` | Medium — admin manual / user guides at handover | Phase 12 |
| `skill-creator` | Used to structure the `redbelt-*` skills | Phase 0 |
| `deep-research` | Hosting/provider evaluation | Phase 11 |
| `artifact-emulator`, `docs`, `pptx`, `google-workspace`, `morning`, `import-memory`, browser/computer-use skills | Low | — |

## 3. Built-in Claude Code skills

`code-review`, `security-review`, `simplify`, `run`, `init`, `loop`,
`session-start-hook`, `update-config`, `claude-api`, `dataviz`. **`code-review`**
and **`security-review`** are mandatory quality-gate steps (see
[QUALITY-GATES.md](QUALITY-GATES.md)). `dataviz` governs the few charts allowed in
reports.

## 4. Pre-installed tooling (container)

Node 22, Python 3.13, PostgreSQL 16 client + server binaries, Chromium +
Playwright (pre-installed; do not reinstall), `gh` CLI (REST only).

## 5. Missing capabilities — evaluation (§3.2)

| Capability | Covered by | Gap? |
|---|---|---|
| Architecture, plans, brainstorming | `redbelt-architecture` + **superpowers** (`brainstorming`, `writing-plans`) | superpowers recommended |
| TDD | **superpowers** `test-driven-development` + `redbelt-qa` | superpowers recommended |
| Systematic debugging, verification before completion | **superpowers** | superpowers recommended |
| Code review | built-in `code-review`; superpowers `requesting-code-review` | — |
| Frontend engineering | `ui-styling`, Anthropic `frontend-design` | — |
| Backend / API / DB / PostgreSQL / migrations | `redbelt-database`, `redbelt-architecture` | Covered by project skills |
| Application security / OWASP | built-in `security-review` + `redbelt-security` | — |
| Browser testing | Playwright (pre-installed) + `redbelt-qa`; Anthropic `webapp-testing` optional | — |
| Accessibility | `redbelt-ui-ux` checklist + axe-core (dev dependency, Phase 2) | — |
| Performance | k6 or autocannon (Phase 10) | Add as dev dependency later |
| DevOps / CI | GitHub Actions (Phase 0/11) | — |
| Excel migration | `xlsx` + `redbelt-data-migration` | — |
| Financial accounting logic | `redbelt-finance` | Requires accountant review (OD-010) |

## 6. Third-party sources reviewed (§3.3)

### obra/superpowers — **Recommended**

| Check | Result |
|---|---|
| Commit inspected | `522986d` (2026-12-11) — actively maintained |
| Licence | MIT |
| Skills | 15: brainstorming, writing-plans, executing-plans, test-driven-development, systematic-debugging, verification-before-completion, requesting/receiving-code-review, subagent-driven-development, dispatching-parallel-agents, using-git-worktrees, finishing-a-development-branch, writing-skills, using-superpowers, diagnosing-superpowers |
| Hooks | One `SessionStart` hook (`hooks/session-start`): reads its own `skills/using-superpowers/SKILL.md` and injects it as context. No network, no `eval`, no secret reads. |
| MCP servers | None |
| Install scripts | None executed on install |
| Conflicts | Its "subagent-driven-development" encourages spawning subagents; this project's CLAUDE.md limits that to when the owner asks. Its git-worktree skill is compatible with the branch rules. |

**Not installed by me:** plugin installation is an interactive Claude Code
command that this cloud session cannot run, and marketplace availability could
not be verified from here. **Owner action** (in a local Claude Code terminal):

```
/plugin marketplace add obra/superpowers-marketplace   # if not already available
/plugin install superpowers@superpowers-marketplace
```

(The master prompt suggests `superpowers@claude-plugins-official`; check which
marketplace lists it with `/plugin` → *Browse* before installing.)

### anthropics/skills — **Already covered**

Inspected commit dated 2026-12-04 (Apache-2.0 per skill). `xlsx`, `pdf`, `docx`,
`pptx`, `skill-creator` are already synced into this environment.
`frontend-design` (aesthetic guidance) and `webapp-testing` (Playwright helper)
are optional; Playwright is already available, so `webapp-testing` is not
required. No installation needed.

## 7. Security notes

- No third-party code was executed. Repositories were cloned shallowly into the
  session scratchpad and read only.
- Taste Skill's Stop hook executes Node scripts automatically when armed; keep it
  unarmed in this repository.
- Image-generation skills/connectors (design, logo-generator, Higgsfield) send
  prompts to external providers — never include client personal data.
