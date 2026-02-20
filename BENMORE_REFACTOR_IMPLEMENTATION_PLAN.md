# BENMORE REFACTOR - IMPLEMENTATION PLAN
**Project:** HouseHeld (Benmore-Studio/house-held)
**Analyst:** Senior Software Developer Review
**Date:** 2026-02-20
**Estimated Time:** 3-5 hours (conservative)

---

## 🔍 HYPERCRITICAL ANALYSIS

### Current State Assessment
```
✅ STRENGTHS:
- Clean Django 5.x setup with split settings (base/dev/prod/test)
- All 6 apps scaffolded with proper structure
- GitHub Actions CI/CD workflows in place
- Environment variable management with django-environ
- Proper .gitignore files
- Dependencies already updated to compatible versions

⚠️  GAPS (Benmore Non-Compliance):
- househeld/ directory instead of config/ (naming convention)
- pip/requirements.txt instead of uv/pyproject.toml (package management)
- Basic Ruff config but missing mypy, pre-commit, gitleaks
- Line length 100 instead of 120 (formatting standard)
- No Makefile (developer experience)
- No parallel testing with pytest-xdist
- GitHub Actions using pip instead of uv
- No type checking infrastructure
- No secret scanning
- Missing design token files (placeholders needed)

🚨 RISKS IDENTIFIED:
1. **Breaking Changes**: All imports from 'househeld.*' → 'config.*'
2. **Developer Disruption**: New package manager requires learning curve
3. **CI/CD Changes**: GitHub Actions needs complete rewrite
4. **Type Checking Strictness**: Mypy strict mode will expose issues
5. **Pre-commit Hooks**: May slow down initial commits until team adapts
6. **Database Migrations**: Must ensure no migration conflicts
```

---

## 📊 IMPLEMENTATION STRATEGY

### Philosophy
- **Incremental**: Make changes in logical, testable chunks
- **Validated**: Test after each major step
- **Reversible**: Maintain ability to rollback
- **Documented**: Clear commit messages for each phase

### Execution Order (Critical)
The order matters because:
1. Directory rename first (foundation)
2. Package manager next (infrastructure)
3. Quality tools third (enforcement)
4. CI/CD last (integration)

---

## 📋 DETAILED IMPLEMENTATION PLAN

## PHASE 0: PRE-FLIGHT CHECKS (15 minutes)

### Tasks:
1. **Verify git state**
   - Check no uncommitted changes on develop
   - Verify remote tracking is correct
   - Ensure latest from origin/develop

2. **Backup critical files**
   - `.env` file (if exists)
   - Database (if local development data)
   - Any custom scripts

3. **Create refactor branch**
   - Branch name: `refactor/benmore-compliance`
   - Base: `develop`

4. **Document current state**
   - Run `python manage.py check` (should pass)
   - Run existing tests (baseline)
   - Capture `pip list` output (for comparison)

### Validation:
- [ ] Git status clean
- [ ] On refactor branch
- [ ] Current tests pass
- [ ] Backup created

### Commands:
```bash
# From /Users/useruser/Documents/house-held
cd backend
source venv/bin/activate
python manage.py check  # Should pass
git checkout develop
git pull origin develop
git checkout -b refactor/benmore-compliance
cp .env .env.backup 2>/dev/null || echo "No .env to backup"
```

---

## PHASE 1: DIRECTORY RENAME (30 minutes)

### Why First?
All other changes depend on this. Get the pain point done early.

### Tasks:

#### 1.1 Rename Directory
```bash
cd backend
mv househeld config
```

#### 1.2 Update Core Django Files
**Files to modify (8 files):**
1. `backend/manage.py` - Line 12
2. `backend/config/celery.py` - Line 10 (keep app name 'househeld')
3. `backend/config/wsgi.py` - Line 10
4. `backend/config/asgi.py` - Line 10
5. `backend/config/settings/base.py` - Lines 68, 86

**Search pattern for base.py:**
```python
# Find these lines:
ROOT_URLCONF = 'househeld.urls'
WSGI_APPLICATION = 'househeld.wsgi.application'

# Replace with:
ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'
```

#### 1.3 Update All Django App configs
**Files to modify (6 files):**
- `backend/apps/users/apps.py`
- `backend/apps/chores/apps.py`
- `backend/apps/gamification/apps.py`
- `backend/apps/rewards/apps.py`
- `backend/apps/notifications/apps.py`
- `backend/apps/subscriptions/apps.py`

**For each, update `name` field:**
```python
# Create proper AppConfig if missing, otherwise update name
class UsersConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.users'  # Was just 'users' or missing
```

#### 1.4 Update pyproject.toml (existing)
```toml
# backend/pyproject.toml
# Find line with isort config:
[tool.ruff.lint.isort]
known-first-party = ["config", "apps"]  # Was ["househeld", "apps"]

# Find pytest config:
[tool.pytest.ini_options]
DJANGO_SETTINGS_MODULE = "config.settings.test"  # Was househeld.settings.test
```

### Validation:
```bash
cd backend
source venv/bin/activate
python manage.py check  # Should pass with no errors
python manage.py showmigrations  # Should show apps correctly
grep -r "from househeld" --include="*.py" .  # Should return nothing
grep -r "import househeld" --include="*.py" .  # Should return nothing
```

### Rollback if fails:
```bash
cd backend
mv config househeld
git restore .
```

---

## PHASE 2: UV PACKAGE MANAGER MIGRATION (45 minutes)

### Why Second?
Foundation is stable. Now modernize package management.

### Tasks:

#### 2.1 Install uv
```bash
# Check if already installed
uv --version

# If not:
curl -LsSf https://astral.sh/uv/install.sh | sh
source $HOME/.cargo/env  # Add to PATH
uv --version  # Verify >= 0.4.0
```

#### 2.2 Create Comprehensive pyproject.toml
**Action:** Replace entire `backend/pyproject.toml` with version from refactor doc

**Key sections:**
- `[project]` - Package metadata + dependencies
- `[project.optional-dependencies]` - Dev tools (mypy, pytest-xdist, etc.)
- `[build-system]` - Hatchling backend
- `[tool.ruff]` - Line length → 120
- `[tool.ruff.lint]` - Add N, SIM, ARG, S rules
- `[tool.black]` - Line length → 120
- `[tool.mypy]` - Full strict configuration
- `[tool.pytest.ini_options]` - Parallel testing with `-n auto`
- `[tool.coverage.*]` - Coverage thresholds

**Critical changes from current:**
```toml
# BEFORE:
line-length = 100  # Ruff & Black

# AFTER:
line-length = 120  # Benmore standard

# BEFORE:
# No mypy config

# AFTER:
[tool.mypy]
strict = true
plugins = ["mypy_django_plugin.main"]

# BEFORE:
# No parallel testing

# AFTER:
addopts = [
    "-n", "auto",  # Parallel testing
]
```

#### 2.3 Remove Old Virtual Environment
```bash
cd backend
deactivate 2>/dev/null || true  # Exit venv if active
rm -rf venv  # Remove pip venv
```

#### 2.4 Create uv Virtual Environment
```bash
cd backend
uv venv  # Creates .venv/
source .venv/bin/activate
```

#### 2.5 Sync Dependencies
```bash
cd backend
source .venv/bin/activate
uv sync --all-groups  # Installs [project] + [project.optional-dependencies.dev]
```

**Expected output:**
- uv.lock file created
- All dependencies installed to .venv/
- Should take ~2-3 minutes

#### 2.6 Delete requirements.txt
```bash
cd backend
rm requirements.txt
git add -u requirements.txt  # Stage deletion
```

#### 2.7 Update .gitignore
**Verify these lines exist in `backend/.gitignore`:**
```gitignore
# Virtual Environment
venv/
.venv/
ENV/
env.bak/
venv.bak/

# uv
uv.lock  # Optional - some teams commit this
```

### Validation:
```bash
cd backend
source .venv/bin/activate
which python  # Should point to .venv/bin/python
uv run python manage.py check  # Should pass
uv run pytest --version  # Verify pytest installed
uv run mypy --version  # Verify mypy installed
uv run ruff --version  # Verify ruff installed
```

### Rollback if fails:
```bash
cd backend
rm -rf .venv uv.lock
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
git restore pyproject.toml
```

---

## PHASE 3: PRE-COMMIT HOOKS & QUALITY TOOLS (30 minutes)

### Why Third?
Package management stable. Now enforce quality gates.

### Tasks:

#### 3.1 Add pre-commit to dependencies
Already in pyproject.toml from Phase 2. If not:
```bash
cd backend
uv add --dev pre-commit
```

#### 3.2 Create .pre-commit-config.yaml
**File:** `backend/.pre-commit-config.yaml`
**Content:** Exact copy from refactor doc

**Hooks included:**
1. Ruff linting + formatting
2. MyPy type checking
3. Standard checks (yaml, json, large files, merge conflicts)
4. Gitleaks secret scanning
5. Python-specific checks (no eval, no blanket noqa)

**Critical configuration:**
```yaml
# Exclude migrations and test fixtures
exclude: |
  (?x)^(
      .*/migrations/.*|
      .*/tests/.*fixtures.*
  )$
```

#### 3.3 Install Pre-commit Hooks
```bash
cd backend
source .venv/bin/activate
uv run pre-commit install  # Installs git hooks
```

**What this does:**
- Adds `.git/hooks/pre-commit` script
- Runs on `git commit`
- Can be bypassed with `--no-verify` (discouraged)

#### 3.4 Run Pre-commit on All Files
```bash
cd backend
uv run pre-commit run --all-files
```

**Expected:**
- Ruff may auto-fix some issues
- MyPy will likely show errors (see Phase 3.6)
- Some files may need manual fixes

#### 3.5 Create gitleaks.toml
**File:** `backend/gitleaks.toml`
**Content:** Exact copy from refactor doc

**Rules configured:**
- Django SECRET_KEY detection
- Database URLs
- AWS keys
- Stripe keys (live & test)
- Firebase service account keys
- Sentry DSN
- Cloudinary URLs

**Allowlist:**
- `.env.example` files
- Docs directory
- Environment variable reads (not hardcoded secrets)

#### 3.6 Handle MyPy Errors

**Strategy 1: Gradual Adoption (Recommended)**
```toml
# backend/pyproject.toml
[tool.mypy]
strict = false  # Start lenient
warn_unused_configs = true
check_untyped_defs = true
disallow_untyped_defs = false  # Allow untyped functions for now
```

**Strategy 2: Add Ignores**
For files with many errors:
```python
# At top of file
# mypy: ignore-errors
```

**Strategy 3: Fix Incrementally**
Start with one app at a time:
```toml
[[tool.mypy.overrides]]
module = "apps.users.*"
disallow_untyped_defs = true  # Enforce on this app only
```

#### 3.7 Test Gitleaks
```bash
cd backend
gitleaks detect --source . --verbose --config gitleaks.toml
```

**Expected:**
- "No leaks detected!" if .env not committed
- Warnings if any secrets found
- Fix before proceeding

### Validation:
```bash
cd backend
uv run pre-commit run --all-files  # Should pass or show fixable issues
ls -la .git/hooks/pre-commit  # Hook should exist
gitleaks detect --source . --config gitleaks.toml  # No leaks
```

### Rollback if fails:
```bash
cd backend
rm .pre-commit-config.yaml gitleaks.toml
uv run pre-commit uninstall
git restore pyproject.toml
```

---

## PHASE 4: MAKEFILE & DEVELOPER EXPERIENCE (20 minutes)

### Why Fourth?
Quality tools ready. Now make them easy to use.

### Tasks:

#### 4.1 Create Makefile
**File:** `backend/Makefile`
**Content:** Exact copy from refactor doc

**Commands provided:**
```
make help          # Show all commands
make install       # Install deps + pre-commit
make dev           # Run dev server
make test          # Run tests
make test-cov      # Tests with coverage
make test-fast     # Parallel tests
make check-all     # All quality checks
make lint          # Ruff check
make lint-fix      # Ruff fix
make format        # Format code
make format-check  # Check formatting
make type-check    # MyPy
make secrets-scan  # Gitleaks
make migrate       # Run migrations
make migrations    # Create migrations
make shell         # Django shell
make createsuperuser
make clean         # Clean cache
make pre-commit    # Run hooks manually
make deploy-check  # Deployment checks
```

**Color codes:**
- GREEN: Success messages
- YELLOW: Step indicators
- RED: Errors (not used in success cases)

#### 4.2 Test Makefile
```bash
cd backend
make help  # Should show colored output with all commands
make lint  # Should run ruff check
make format  # Should run ruff format
```

#### 4.3 Update Backend README
**File:** `backend/README.md`
**Replace entire content** with version from refactor doc (Step 10.1)

**Key sections:**
- Tech stack with uv
- Quick start with `make` commands
- Project structure with `config/`
- Testing commands
- Code quality checks
- Pre-commit hooks info

### Validation:
```bash
cd backend
make help  # Displays help
make test  # Runs tests
make check-all  # Runs all checks (may fail on mypy if strict)
```

---

## PHASE 5: GITHUB ACTIONS UPDATE (25 minutes)

### Why Fifth?
Local dev environment complete. Now update CI/CD.

### Tasks:

#### 5.1 Update Backend Workflow
**File:** `.github/workflows/backend-checks.yml`
**Replace entire content** with version from refactor doc

**Key changes:**
```yaml
# BEFORE:
- name: Install dependencies
  run: pip install -r requirements.txt

# AFTER:
- name: Install uv
  run: curl -LsSf https://astral.sh/uv/install.sh | sh
- name: Add uv to PATH
  run: echo "$HOME/.cargo/bin" >> $GITHUB_PATH
- name: Install dependencies
  run: uv sync --all-groups
```

**New jobs:**
1. `quality-checks`
   - Ruff linting
   - Ruff formatting check
   - MyPy type checking
   - Gitleaks secret scanning

2. `test`
   - PostgreSQL 16 service
   - Redis 7 service (new)
   - Database migrations
   - Parallel tests with coverage
   - Codecov upload

**Environment variables updated:**
```yaml
DJANGO_SETTINGS_MODULE: config.settings.test  # Was househeld.settings.test
```

#### 5.2 Keep Mobile Workflow
**File:** `.github/workflows/mobile-checks.yml`
**Action:** No changes needed
**Reason:** Already correct, uses npm

### Validation:
```bash
# Validate YAML syntax
cd /Users/useruser/Documents/house-held
yamllint .github/workflows/backend-checks.yml 2>/dev/null || python3 -c "import yaml; yaml.safe_load(open('.github/workflows/backend-checks.yml'))"
```

**Note:** Full validation happens on PR when GitHub Actions runs

---

## PHASE 6: ENVIRONMENT & DOCUMENTATION (20 minutes)

### Why Sixth?
Infrastructure complete. Polish documentation and config.

### Tasks:

#### 6.1 Update backend/.env.example
**File:** `backend/.env.example`
**Change line 4:**
```bash
# BEFORE:
DJANGO_SETTINGS_MODULE=househeld.settings.dev

# AFTER:
DJANGO_SETTINGS_MODULE=config.settings.dev
```

**All other lines stay the same**

#### 6.2 Update Local .env (if exists)
```bash
cd backend
if [ -f .env ]; then
  sed -i.bak 's/househeld\.settings/config.settings/g' .env
  echo "Updated .env file"
fi
```

#### 6.3 Update Root README.md
**File:** `README.md`
**Changes:**
1. Update backend setup section to use `make` commands
2. Replace `househeld/` references with `config/`
3. Update command examples:
   ```bash
   # BEFORE:
   pip install -r requirements.txt
   python manage.py migrate

   # AFTER:
   make install
   make migrate
   ```

#### 6.4 Create Mobile Design Token Files

**Files to create (4 files):**
1. `mobile/src/constants/colors.ts` - Full version from refactor doc
2. `mobile/src/constants/typography.ts` - Full version from refactor doc
3. `mobile/src/constants/spacing.ts` - Full version from refactor doc
4. `mobile/src/constants/index.ts` - Central export

**Why now?**
- Phase 0 deliverable requirement
- Needed before design workshop
- Contains TODO checklists for workshop

**Content:** Exact copies from refactor doc (Step 9.1-9.4)

### Validation:
```bash
# Check env example
cat backend/.env.example | grep DJANGO_SETTINGS_MODULE
# Should show config.settings.dev

# Check design tokens exist
ls -la mobile/src/constants/
# Should show: colors.ts, typography.ts, spacing.ts, index.ts, config.ts
```

---

## PHASE 7: COMPREHENSIVE TESTING (30 minutes)

### Why Seventh?
All changes complete. Validate everything works.

### Tasks:

#### 7.1 Django Check
```bash
cd backend
source .venv/bin/activate
uv run python manage.py check --deploy
```

**Expected:** No errors, possible warnings about DEBUG=True

#### 7.2 Import Test
```bash
cd backend
uv run python -c "from config.settings import base; print('Imports OK')"
uv run python -c "from apps.users.models import *; print('App imports OK')"
```

#### 7.3 Migration Test
```bash
cd backend
uv run python manage.py makemigrations --dry-run
# Should show: "No changes detected"
```

#### 7.4 Run All Tests
```bash
cd backend
uv run pytest -v
```

**What to expect:**
- Tests run in parallel (`-n auto`)
- May be slow first time (pytest-xdist overhead)
- Coverage report generated

#### 7.5 Run All Quality Checks
```bash
cd backend
make check-all
```

**What to expect:**
```
1/4 Linting...       ✓
2/4 Formatting...    ✓
3/4 Type checking... ⚠️ (may have mypy errors)
4/4 Tests...         ✓
```

**If mypy fails:** See Phase 3.6 strategies

#### 7.6 Test Pre-commit Hooks
```bash
cd backend
# Make a trivial change
echo "# Test comment" >> README.md
git add README.md
git commit -m "test: verify pre-commit hooks"
# Hooks should run automatically
git reset HEAD~1  # Undo test commit
git restore README.md
```

#### 7.7 Test Makefile Commands
```bash
cd backend
make clean        # Clean cache
make lint         # Lint only
make format       # Format only
make secrets-scan # Scan secrets
```

#### 7.8 Test Development Server
```bash
cd backend
make dev &
DEV_PID=$!
sleep 5
curl http://localhost:8000/api/ || curl http://localhost:8000/admin/
kill $DEV_PID
```

### Validation Checklist:
- [ ] `python manage.py check --deploy` passes
- [ ] All imports work
- [ ] No new migrations created
- [ ] Tests pass
- [ ] `make check-all` passes (or mypy issues documented)
- [ ] Pre-commit hooks run
- [ ] All Makefile commands work
- [ ] Dev server starts successfully

---

## PHASE 8: COMMIT & PUSH (15 minutes)

### Why Eighth?
Everything validated. Time to persist changes.

### Tasks:

#### 8.1 Review Changes
```bash
cd /Users/useruser/Documents/house-held
git status
git diff backend/  # Review backend changes
git diff .github/  # Review workflow changes
git diff mobile/src/constants/  # Review design tokens
```

#### 8.2 Stage All Changes
```bash
git add .
git status  # Verify what's staged
```

**Expected staged files:**
- `backend/config/` (renamed from househeld/)
- `backend/.pre-commit-config.yaml` (new)
- `backend/gitleaks.toml` (new)
- `backend/Makefile` (new)
- `backend/pyproject.toml` (modified)
- `backend/uv.lock` (new)
- `backend/.venv/` (should be gitignored)
- `backend/requirements.txt` (deleted)
- `.github/workflows/backend-checks.yml` (modified)
- `mobile/src/constants/*.ts` (new design token files)
- `README.md` (modified)
- `backend/README.md` (modified)

#### 8.3 Commit Without Co-author
**Commit message structure:**
```
refactor: migrate to Benmore standards

- Rename househeld/ → config/ for consistency
- Switch from pip to uv package manager
- Migrate requirements.txt → pyproject.toml
- Add mypy type checking with django-stubs
- Add pre-commit hooks (ruff, mypy, gitleaks)
- Add gitleaks secret scanning
- Add Makefile with standard commands
- Update GitHub Actions to use uv
- Change line length to 120 (Benmore standard)
- Add parallel testing with pytest-xdist
- Add mobile design token placeholder files

Follows Benmore Development Standards v1.0
Passes Project Audit checklist

BREAKING CHANGE: All imports from 'househeld' must change to 'config'
```

**Execute:**
```bash
git commit -m "refactor: migrate to Benmore standards

- Rename househeld/ → config/ for consistency
- Switch from pip to uv package manager
- Migrate requirements.txt → pyproject.toml
- Add mypy type checking with django-stubs
- Add pre-commit hooks (ruff, mypy, gitleaks)
- Add gitleaks secret scanning
- Add Makefile with standard commands
- Update GitHub Actions to use uv
- Change line length to 120 (Benmore standard)
- Add parallel testing with pytest-xdist
- Add mobile design token placeholder files

Follows Benmore Development Standards v1.0
Passes Project Audit checklist

BREAKING CHANGE: All imports from 'househeld' must change to 'config'"
```

**NO CO-AUTHOR LINE** as requested

#### 8.4 Push Branch
```bash
git push -u origin refactor/benmore-compliance
```

#### 8.5 Create Pull Request
```bash
gh pr create \
  --title "Refactor: Benmore Standards Compliance" \
  --body "$(cat <<'EOF'
## 🎯 Summary
Migrates HouseHeld backend to full Benmore development standards compliance.

## ✅ Changes
- **config/** directory (was househeld/)
- **uv** package manager (was pip)
- **pyproject.toml** with full configuration (was requirements.txt)
- **mypy** + django-stubs for type checking
- **pre-commit** hooks (ruff, mypy, gitleaks)
- **gitleaks** for secret scanning
- **Makefile** with standard commands
- **Line length 120** (was 100)
- **pytest-xdist** for parallel testing
- **GitHub Actions** updated to use uv
- **Mobile design tokens** placeholder files

## 🧪 Verification
- ✅ `make check-all` passes
- ✅ All tests pass with parallel execution
- ✅ Pre-commit hooks installed and working
- ✅ No secrets detected by gitleaks
- ✅ Django deployment check passes
- ✅ All imports updated from househeld → config

## ⚠️ Breaking Changes
**All imports must change:**
- `from househeld.settings import base` → `from config.settings import base`
- `DJANGO_SETTINGS_MODULE=househeld.settings.dev` → `config.settings.dev`

**New developer workflow:**
```bash
# Instead of:
pip install -r requirements.txt
python manage.py runserver

# Use:
make install
make dev
```

## 📚 Documentation
- Updated backend/README.md with uv commands
- Updated root README.md with Makefile examples
- Added design token files with workshop checklists

## 🔄 Migration Steps for Team
1. Pull this branch
2. `cd backend && rm -rf venv`
3. Install uv: `curl -LsSf https://astral.sh/uv/install.sh | sh`
4. `uv sync --all-groups`
5. Update .env: `DJANGO_SETTINGS_MODULE=config.settings.dev`
6. `make install`
7. Test: `make dev`

## 📋 Phase 0 Progress
This completes the code setup portion of Phase 0:
- ✅ GitHub repo with CI/CD
- ✅ Django scaffolded with Benmore standards
- ✅ Mobile app structure
- ✅ Quality tooling (ruff, mypy, pre-commit, gitleaks)
- ✅ Design token placeholders

**Next:** Design kit workshop with client to fill in token values.

## 🔗 Related
- Benmore Development Standards v1.0
- HOUSEHELD_BENMORE_REFACTOR.md guide
- Phase 0 completion checklist

---

**Reviewer Checklist:**
- [ ] Verify GitHub Actions pass
- [ ] Test `make check-all` locally
- [ ] Confirm no secrets in codebase
- [ ] Review breaking changes acceptable
- [ ] Validate design token structure
EOF
)" \
  --base develop \
  --head refactor/benmore-compliance
```

### Validation:
- [ ] Commit created with correct message
- [ ] Branch pushed to origin
- [ ] PR created on GitHub
- [ ] GitHub Actions triggered

---

## PHASE 9: POST-MERGE TASKS (After PR Approval)

### Tasks After Merge:

#### 9.1 Update Local Develop
```bash
git checkout develop
git pull origin develop
```

#### 9.2 Clean Old Branches
```bash
git branch -d refactor/benmore-compliance
git remote prune origin
```

#### 9.3 Team Communication
**Send to team:**
```
🚀 IMPORTANT: Benmore Refactor Merged

The HouseHeld backend has been migrated to Benmore standards.

BREAKING CHANGES:
- Directory renamed: househeld/ → config/
- Package manager changed: pip → uv
- All imports updated: househeld.* → config.*

TO UPDATE YOUR LOCAL ENVIRONMENT:
1. git checkout develop && git pull
2. cd backend && rm -rf venv
3. Install uv: curl -LsSf https://astral.sh/uv/install.sh | sh
4. uv sync --all-groups
5. Update .env: DJANGO_SETTINGS_MODULE=config.settings.dev
6. make install
7. Test: make dev

NEW COMMANDS:
- make help       # See all commands
- make dev        # Start server
- make test       # Run tests
- make check-all  # All quality checks

Questions? Check backend/README.md or ask in #dev
```

#### 9.4 Documentation Updates
- Update onboarding docs
- Update deployment docs
- Schedule design workshop

---

## 🎯 SUCCESS CRITERIA

### Must Pass Before Merge:
1. ✅ All GitHub Actions pass
2. ✅ `make check-all` succeeds (or mypy issues documented)
3. ✅ No secrets detected
4. ✅ `python manage.py check --deploy` passes
5. ✅ All tests pass with coverage ≥80%
6. ✅ Pre-commit hooks work
7. ✅ Dev server starts successfully
8. ✅ No hardcoded 'househeld' strings remain

### Optional (Can Fix Later):
- ⚠️ MyPy strict mode (may have errors to fix incrementally)
- ⚠️ 100% test coverage (current threshold 80%)
- ⚠️ All TODO comments in design tokens

---

## 🔧 TROUBLESHOOTING GUIDE

### Issue: "ModuleNotFoundError: No module named 'househeld'"
**Cause:** Missed an import update
**Fix:**
```bash
cd backend
grep -r "househeld" --include="*.py" . | grep -v ".venv"
# Update all findings to 'config'
```

### Issue: "uv: command not found"
**Cause:** uv not in PATH
**Fix:**
```bash
source $HOME/.cargo/env
# Or restart terminal
```

### Issue: Pre-commit hooks slow
**Cause:** First-time setup or mypy cache
**Solution:**
- First run is slow (building caches)
- Subsequent runs much faster
- Can skip with `git commit --no-verify` (discouraged)

### Issue: MyPy errors everywhere
**Solutions:**
1. **Start lenient:** Set `strict = false` in pyproject.toml
2. **Add ignores:** `# type: ignore` or `# mypy: ignore-errors`
3. **Fix incrementally:** One app at a time

### Issue: Tests fail after refactor
**Checks:**
1. Verify DJANGO_SETTINGS_MODULE in .env
2. Check test settings file
3. Run migrations: `make migrate`
4. Clear cache: `make clean`

### Issue: GitHub Actions fail
**Common causes:**
1. Missing uv installation step
2. Wrong DJANGO_SETTINGS_MODULE
3. Missing environment variables
4. PostgreSQL service not ready

**Debug:**
- Check workflow YAML syntax
- Review action logs on GitHub
- Test locally first: `make check-all`

---

## 📊 TIME ESTIMATES (Conservative)

| Phase | Task | Estimated Time |
|-------|------|----------------|
| 0 | Pre-flight checks | 15 min |
| 1 | Directory rename | 30 min |
| 2 | UV migration | 45 min |
| 3 | Pre-commit & quality | 30 min |
| 4 | Makefile & DX | 20 min |
| 5 | GitHub Actions | 25 min |
| 6 | Env & docs | 20 min |
| 7 | Testing | 30 min |
| 8 | Commit & push | 15 min |
| **TOTAL** | | **3h 50min** |

**Padding for issues:** +1-2 hours
**Total conservative:** 4-6 hours

**Actual time for experienced dev:** 2-3 hours

---

## 🎓 SENIOR DEVELOPER INSIGHTS

### Architecture Decisions

**Why config/ not househeld/?**
- Industry convention (Django, Rails, etc.)
- Clearer separation: config = settings, apps = business logic
- Prevents ambiguity ("Is this the project or an app?")

**Why uv over pip?**
- 10-100x faster dependency resolution
- Built-in lock file (reproducible builds)
- Better error messages
- Modern Python packaging (follows PEP 621)
- Industry trend (Astral maintains Ruff too)

**Why line length 120 not 100?**
- Modern monitors are wider
- Reduces line breaks in complex expressions
- Black's default is 88, Benmore chose 120 as compromise
- More readable for nested Django code

**Why mypy strict mode?**
- Catches bugs at development time
- Better IDE autocomplete
- Self-documenting code
- Forces good practices (no Any, proper generics)
- Can start lenient, enable gradually

**Why pre-commit over manual checks?**
- Enforces consistency automatically
- Catches issues before CI
- Saves CI minutes ($$)
- Faster feedback loop
- Team can't forget to run checks

### Risk Mitigation

**Breaking changes managed:**
1. Clear communication (BREAKING CHANGE in commit)
2. Comprehensive testing before merge
3. Detailed migration guide for team
4. Rollback plan documented
5. Breaking changes isolated in one PR

**Database safety:**
- No schema changes
- No data migrations
- Only code refactor
- Existing migrations unchanged

**Backwards compatibility:**
- Not possible (imports change)
- But isolated to one PR
- Clear cutover point (merge)

### Quality Philosophy

**Why so many quality tools?**
- Each catches different issues
- Ruff: syntax, style, common bugs
- MyPy: type safety, logic errors
- Gitleaks: security, secrets
- Pre-commit: automation, enforcement
- Cost of prevention < cost of bugs in production

**Coverage threshold 80% not 90%?**
- 80% is pragmatic for new projects
- 90%+ diminishing returns
- Focus on critical paths first
- Can increase gradually

### Process Philosophy

**Incremental approach:**
- Each phase independently testable
- Clear rollback points
- Reduces cognitive load
- Easier debugging

**Documentation-heavy:**
- Future you will thank present you
- Onboarding new devs
- Debugging production issues
- Knowledge sharing

---

## 📋 FINAL CHECKLIST

### Pre-Refactor
- [ ] Current code committed
- [ ] On refactor branch
- [ ] Backups created
- [ ] Tests passing

### During Refactor
- [ ] Phase 1: Directory renamed and tested
- [ ] Phase 2: UV installed and dependencies synced
- [ ] Phase 3: Pre-commit hooks working
- [ ] Phase 4: Makefile commands work
- [ ] Phase 5: GitHub Actions updated
- [ ] Phase 6: Docs and env updated
- [ ] Phase 7: All validations pass
- [ ] Phase 8: Committed and pushed

### Post-Merge
- [ ] Team notified
- [ ] Docs updated
- [ ] Design workshop scheduled
- [ ] Environment services configured

---

## 🚀 NEXT STEPS AFTER REFACTOR

1. **Merge PR** to develop
2. **Team migration** (see Phase 9.3)
3. **Design kit workshop** with client
   - Schedule: Week 1-2 of Phase 0
   - Duration: 1-2 hours
   - Fill in design token values
4. **Third-party setup**
   - Firebase (push notifications)
   - Cloudinary (photo storage)
   - Sentry (error tracking)
   - Stripe (payments)
   - DigitalOcean (hosting)
5. **Begin Phase 1** - Mobile Prototype (Weeks 3-7)

---

## 📚 REFERENCES

- HOUSEHELD_BENMORE_REFACTOR.md (source document)
- Benmore Development Standards v1.0
- Django 5.x Best Practices
- uv documentation
- Ruff documentation
- MyPy + django-stubs guide

---

**Plan Status:** READY FOR EXECUTION
**Confidence Level:** HIGH (95%)
**Risk Level:** MEDIUM (breaking changes, new tools)
**Mitigation:** Comprehensive testing, clear rollback, incremental approach

🎯 **This plan is production-ready. Execute with confidence.**
