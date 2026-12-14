# Defect Register

Severity: **Critical** (security breach, financial misstatement, data loss, system unusable) ·
**High** (major function broken, no workaround) · **Medium** (function impaired, workaround exists) ·
**Low** (cosmetic/minor).

| ID | Date | Severity | Area | Description | Found by | Status | Fix ref |
|---|---|---|---|---|---|---|---|
| D-001 | 2026-12-12 | High | Database spike | Journal balance trigger used one function for both `journal_entries` and `journal_lines`; `NEW.entry_id` does not exist on entries, so posting failed. | `run_spike.sh` (8 failures) | Fixed — split into per-table trigger functions; spike 22/22 | Phase 1 commit |
| D-002 | 2026-12-12 | Medium | Web shell | Closed drawers rendered as a white panel over the page: the design CSS sets `display` on `.drawer`, overriding a closed `<dialog>`'s hidden state. | First browser run (screenshot) | Fixed: `dialog:not([open]) { display: none }` in packages/ui app.css | Phase 3 web commit |
| D-003 | 2026-12-12 | Low | Web shell | Pages with tables scrolled sideways by 10 px on mobile: the screen-reader-only "Actions" header (`position: absolute`) escaped the table's scroll container. | e2e overflow check | Fixed: `.table-wrap { position: relative }` | Phase 3 web commit |
| D-004 | 2026-12-12 | High | Build | Root `pnpm build` passed unquoted `./packages/**` filters; the shell expanded them and pnpm treated a package path as the script name once a second package existed. | Running the build | Fixed: `pnpm -r run build` | Phase 3 web commit |
| D-005 | 2026-12-12 | High (deployment) | Web → API proxy | Next.js does not add the client IP to `X-Forwarded-For` and passes a client-supplied value through. With `TRUST_PROXY_HOPS=0` all users share one IP (shared login throttle, useless audit IP); trusting the header without a front proxy lets clients fake it. | Echo-server test | Mitigated by deployment rule (DEPLOYMENT §5a: front proxy appends XFF, `TRUST_PROXY_HOPS=1`). To verify in staging (OD-017). | DEPLOYMENT.md |
| D-006 | 2026-12-12 | Medium | Build | `API_URL` is baked into the web build (rewrites are build-time); the e2e web server on another port called the wrong API ("Origin not allowed"). | e2e run | Documented (DEPLOYMENT §5b); e2e stack refuses a build that points elsewhere; `test:e2e` builds with the e2e API URL | Phase 3 web commit |
| D-007 | 2026-12-14 | High | Classes API | `GET /classes` without a branch filter returned an empty list for organisation-wide users: Prisma treats `OR: [{}]` as matching nothing. The class list page and the "Add to a class" picker showed no classes. | e2e phase4-zattendance | Fixed: no branch condition when the caller sees every branch; regression test in classes.int | Phase 4 attendance screens commit |
