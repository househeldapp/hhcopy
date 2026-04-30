# PROJECT AUDIT — Benmore Standards Compliance Check

> Run this audit against the current project to identify gaps before the March review. Check every item below and report findings as PASS, FAIL, or NEEDS ATTENTION with specific file paths and line numbers.

---

## 1. Code Quality — Django

Scan all Django files (models, views, serializers, URLs, middleware) and check:

- [ ] No `print()` statements left in code
- [ ] No commented-out code blocks
- [ ] No unused imports
- [ ] No hardcoded secrets, API keys, or credentials (should be in environment variables)
- [ ] All views have proper authentication and permission checks
- [ ] Database queries use `select_related()` / `prefetch_related()` where related objects are accessed — flag any N+1 query risks
- [ ] No raw SQL unless justified with a comment explaining why
- [ ] All user input is validated (serializers, form validation, or manual checks)
- [ ] Error handling exists — no bare `except:` blocks, proper HTTP status codes returned
- [ ] Migrations are clean — no duplicate or conflicting migrations
- [ ] Naming conventions are consistent across models, views, serializers, and URLs
- [ ] Complex logic has comments explaining WHY, not just WHAT
- [ ] No business logic in URLs or serializers that belongs in views or services
- [ ] Settings are properly split or use environment variables for different environments (dev/staging/prod)

---

## 2. Code Quality — React / React Native

Scan all React and React Native files and check:

- [ ] No `console.log()` statements left in code
- [ ] No commented-out code blocks or unused components
- [ ] No unused imports
- [ ] All `useEffect` hooks have correct dependency arrays — flag missing or unnecessary dependencies
- [ ] Side effects are cleaned up (return function in useEffect for listeners, timers, subscriptions)
- [ ] Components handle three states: loading, error, and success/empty
- [ ] No hardcoded API URLs — should use environment config or constants
- [ ] No inline styles unless that is the established project pattern
- [ ] Lists use FlatList (React Native) not ScrollView with `.map()` for large datasets
- [ ] Prop types or TypeScript types are defined where the project uses them
- [ ] Naming conventions are consistent (components PascalCase, functions camelCase, constants UPPER_SNAKE)
- [ ] No API calls directly in components if the project uses a service/api layer — follow existing patterns
- [ ] Keys on mapped/listed elements are stable and unique (not array index unless static list)

---

## 3. Testing

Scan all test files and check coverage:

- [ ] Tests exist for Django views/endpoints — list any views WITHOUT tests
- [ ] Tests exist for Django models with custom methods — list any untested model methods
- [ ] Tests exist for serializer validation logic — list any untested serializers
- [ ] Tests exist for React/RN components — list any components WITHOUT tests
- [ ] Tests check authentication (unauthenticated requests return 401/403)
- [ ] Tests check authorization (users cannot access other users' data)
- [ ] Tests check validation (bad input returns proper errors)
- [ ] Tests check edge cases (empty lists, null values, missing fields)
- [ ] Tests are meaningful — flag any tests that only check "status 200" without verifying response data
- [ ] No test files that are empty or only contain boilerplate
- [ ] All existing tests pass — run the test suite and report failures

---

## 4. Git & Branch Hygiene

Check the git history and current branches:

- [ ] Branch names follow a consistent pattern (e.g., `feature/`, `fix/`, `refactor/` prefixes)
- [ ] No branches with vague names like `test`, `stuff`, `my-branch`, `fix-things`
- [ ] Recent commit messages are descriptive — flag any that say "WIP", "updates", "fix", "changes", or similar vague messages
- [ ] Commits are atomic — flag any single commits that touch unrelated files/features
- [ ] No merge conflicts left unresolved
- [ ] No `.env` files, secrets, or `node_modules` committed to the repo
- [ ] `.gitignore` is properly configured for Django, React, and React Native

---

## 5. PR Descriptions

Check recent pull requests and verify they include:

- [ ] **What changed** — clear description of the changes
- [ ] **Why** — business or technical reason for the change
- [ ] **How to test** — step-by-step instructions a reviewer can follow
- [ ] Related ticket/issue number linked
- [ ] Flag any PRs with empty descriptions or just a title

---

## 6. Pre-Commit Readiness

Check for common issues that should be caught before any commit:

- [ ] No debug/development-only code (print, console.log, debugger statements, TODO/FIXME without tickets)
- [ ] No dead code (functions, classes, or components that are defined but never called/imported anywhere)
- [ ] No duplicate code blocks that should be extracted into shared utilities
- [ ] Environment-specific config is not hardcoded (database URLs, API endpoints, feature flags)
- [ ] Static files and build artifacts are not committed
- [ ] Requirements/dependencies are up to date (requirements.txt, package.json)

---

## Output Format

For each section, report:

```
## Section Name

✅ PASS: [item]
❌ FAIL: [item] — [specific file:line] — [what's wrong and how to fix it]
⚠️  NEEDS ATTENTION: [item] — [specific file:line] — [potential issue, needs manual review]

Summary: X passed, X failed, X need attention
```

After all sections, provide:

```
## Overall Project Health

Total: X passed, X failed, X need attention

Top Priority Fixes (do these first):
1. [Most critical issue]
2. [Second most critical]
3. [Third most critical]

Quick Wins (easy fixes that improve your scorecard):
1. [Easy fix]
2. [Easy fix]
3. [Easy fix]
```
