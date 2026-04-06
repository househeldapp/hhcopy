## Git Workflow

### Branching Strategy
- `main` — production branch. Only updated via PR from `develop`.
  PRs to main are created and merged by the developer (Leke) only.
- `develop` — integration branch. Feature branches merge here first
  via PR.
- `feature/<name>` — feature branches created off `develop` for new
  work.

### Branch Naming Convention
- Features: `feature/m1-auth-profiles-home`, `feature/m2-chores-calendar`
- Bugfixes: `fix/safeareaview-audit`, `fix/tutorial-targets`
- Patches: `patch/m4-final-polish`

### Commit Flow
1. Create feature branch from `develop`
2. Make changes, commit with descriptive message
3. Push feature branch to origin
4. Create PR: feature branch → `develop`
5. PR reviewed (Claude bot via Anthropic API key reviews automatically)
6. Developer merges PR to `develop`
7. Developer creates PR: `develop` → `main`
8. Developer merges to `main`

### Commit Messages
Use conventional commits format:
- `feat: description` — new features
- `fix: description` — bug fixes
- `patch: description` — small targeted fixes
- `chore: description` — tooling, config, non-feature work

### Authorship
**CRITICAL: Claude Code must NEVER be the author or contributor on any
git commit.** Before committing, always verify `git config user.name` and
`git config user.email` are set to the developer's identity, not Claude's.
Check with `git log --format='%an <%ae>' -1` and match previous commits.
**Do NOT add `Co-Authored-By` trailers** — Claude Code should not appear
as author or co-author anywhere on GitHub.

### PR Rules
- PRs to `develop`: can be created by Claude Code, merged by developer
- PRs to `main`: created AND merged by developer (Leke) only
- All PRs must use the PR template at `docs/PR_TEMPLATE.md`
- Required sections: What Changed, Why, How to Test, Related, Checklist
- Scale detail to PR size (see Sizing Guide in template)
- Include file change tables for multi-file PRs

### CI Checks
The `Mobile CI Checks / lint-and-typecheck` job runs on every PR to
`main` or `develop`. All three must pass before merge:
- `npm run lint` — ESLint, 0 errors required (warnings OK)
- `npm run type-check` — TypeScript `tsc --noEmit`, 0 errors
- `npm run format:check` — Prettier, all files must pass
- `.prettierignore` excludes `ios/`, `android/`, `node_modules/`

## EAS Update / SDK Version

- **Current SDK: Expo SDK 54** (`expo: ~54.0.0`)
- **runtimeVersion: `exposdk:54.0.0`** (hardcoded string in `app.json`)
- The bare workflow does NOT support `{ "policy": "sdkVersion" }` — must use a hardcoded string
- When publishing EAS updates, the `runtimeVersion` must match what the device build was compiled with
- Do NOT upgrade to SDK 55 unless a new dev build is also created and distributed
- EAS update branch: `preview`
