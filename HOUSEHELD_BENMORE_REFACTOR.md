# HOUSEHELD → BENMORE STANDARDS REFACTOR GUIDE

**Project:** HouseHeld (Benmore-Studio/house-held)
**Purpose:** Migrate existing setup to full Benmore compliance
**Phase:** Phase 0 (Weeks 1-2)
**Timeline:** 2-4 hours for complete refactor

---

## 🎯 REFACTOR OVERVIEW

### Current State (What You Have)
```
✅ GitHub repo created
✅ Django project with househeld/ directory
✅ pip + requirements.txt
✅ Basic Ruff + Black configuration
✅ Basic GitHub Actions workflows
✅ 6 Django apps scaffolded (users, chores, gamification, rewards, notifications, subscriptions)
✅ Mobile app structure with Expo
✅ Split settings (base/dev/prod/test)
```

### Target State (Benmore Compliance)
```
✅ config/ directory (not househeld/)
✅ uv package manager (not pip)
✅ pyproject.toml (not requirements.txt)
✅ mypy + django-stubs (type checking)
✅ pre-commit hooks (auto quality checks)
✅ gitleaks (secret scanning)
✅ Makefile (standard commands)
✅ Line length 120 (Benmore standard)
✅ pytest-xdist (parallel testing)
✅ Updated GitHub Actions using uv
```

---

## ⚠️ BEFORE YOU START

### Prerequisites
1. **Commit all current work**
   ```bash
   git add .
   git commit -m "chore: checkpoint before Benmore refactor"
   git push origin develop
   ```

2. **Create refactor branch**
   ```bash
   git checkout -b refactor/benmore-compliance
   ```

3. **Backup .env file** (if you have one)
   ```bash
   cp backend/.env backend/.env.backup
   ```

### Safety Notes
- ⚠️ This is a **breaking change** (imports will change)
- ⚠️ All files referencing `househeld` need updating
- ⚠️ Follow steps in exact order
- ⚠️ Test after each major step

---

## 📋 REFACTOR STEPS

## STEP 1: Install uv Package Manager

### 1.1 Install uv
```bash
# macOS/Linux
curl -LsSf https://astral.sh/uv/install.sh | sh

# Verify installation
uv --version
# Should show >= 0.4.0
```

### 1.2 Create uv virtual environment
```bash
cd backend

# Remove old venv if it exists
rm -rf venv

# Create new uv venv
uv venv

# Activate it
source .venv/bin/activate  # macOS/Linux
# OR
.venv\Scripts\activate  # Windows
```

---

## STEP 2: Rename househeld/ → config/

### 2.1 Rename directory
```bash
cd backend
mv househeld config
```

### 2.2 Update manage.py
**File:** `backend/manage.py`

**BEFORE:**
```python
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'househeld.settings.dev')
```

**AFTER:**
```python
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.dev')
```

### 2.3 Update config/__init__.py
**File:** `backend/config/__init__.py`

Keep the celery import as-is, it will still work.

### 2.4 Update config/celery.py
**File:** `backend/config/celery.py`

**BEFORE:**
```python
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'househeld.settings.dev')
app = Celery('househeld')
```

**AFTER:**
```python
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.dev')
app = Celery('househeld')  # Keep 'househeld' here - it's just a name
```

### 2.5 Update config/wsgi.py
**File:** `backend/config/wsgi.py`

**BEFORE:**
```python
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'househeld.settings.dev')
```

**AFTER:**
```python
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.dev')
```

### 2.6 Update config/asgi.py
**File:** `backend/config/asgi.py`

**BEFORE:**
```python
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'househeld.settings.dev')
```

**AFTER:**
```python
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.dev')
```

### 2.7 Update config/settings/base.py
**File:** `backend/config/settings/base.py`

**Find and replace:**
```python
# BEFORE
ROOT_URLCONF = 'househeld.urls'
WSGI_APPLICATION = 'househeld.wsgi.application'

# AFTER
ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'
```

### 2.8 Update all Django app apps.py files

For each app in `backend/apps/`, update the `name` field:

**Example:** `backend/apps/users/apps.py`

**BEFORE:**
```python
class UsersConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'users'
```

**AFTER:**
```python
class UsersConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.users'
```

**Apply this to all 6 apps:**
- apps/users/apps.py
- apps/chores/apps.py
- apps/gamification/apps.py
- apps/rewards/apps.py
- apps/notifications/apps.py
- apps/subscriptions/apps.py

### 2.9 Test the rename
```bash
cd backend

# This should work without errors
python manage.py check

# If you see import errors, you missed a reference
```

---

## STEP 3: Migrate to pyproject.toml

### 3.1 Create pyproject.toml

**File:** `backend/pyproject.toml`

```toml
[project]
name = "househeld"
version = "1.0.0"
description = "Family chore management app with gamification"
requires-python = ">=3.12"
dependencies = [
    # Django Core
    "django>=5.0.6",
    "django-environ>=0.11.2",
    "psycopg2-binary>=2.9.9",

    # Django REST Framework
    "djangorestframework>=3.15.1",
    "djangorestframework-simplejwt>=5.3.1",
    "django-cors-headers>=4.3.1",
    "drf-spectacular>=0.27.2",

    # Celery
    "celery>=5.4.0",
    "redis>=5.0.4",
    "django-celery-beat>=2.6.0",

    # File Storage
    "cloudinary>=1.40.0",
    "django-cloudinary-storage>=0.3.0",

    # Stripe
    "stripe>=9.6.0",

    # Firebase
    "firebase-admin>=6.5.0",

    # Error Tracking
    "sentry-sdk[django]>=2.3.1",

    # Utilities
    "python-dateutil>=2.9.0",
    "pytz>=2024.1",
]

[project.optional-dependencies]
dev = [
    "ruff>=0.4.4",
    "black>=24.4.2",
    "mypy>=1.10.0",
    "django-stubs>=5.0.0",
    "pytest>=8.2.1",
    "pytest-django>=4.8.0",
    "pytest-cov>=5.0.0",
    "pytest-xdist>=3.6.1",
    "factory-boy>=3.3.0",
]

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

# Ruff Configuration (Benmore Standard)
[tool.ruff]
line-length = 120
target-version = "py312"
exclude = [
    ".git",
    "__pycache__",
    "migrations",
    ".venv",
    "venv",
    "build",
    "dist",
]

[tool.ruff.lint]
select = [
    "E",   # pycodestyle errors
    "W",   # pycodestyle warnings
    "F",   # pyflakes
    "I",   # isort
    "N",   # pep8-naming
    "UP",  # pyupgrade
    "B",   # flake8-bugbear
    "C4",  # flake8-comprehensions
    "DJ",  # flake8-django
    "SIM", # flake8-simplify
    "ARG", # flake8-unused-arguments
    "S",   # flake8-bandit (security)
]
ignore = [
    "E501",  # line too long (handled by formatter)
    "B008",  # do not perform function calls in argument defaults
    "S101",  # use of assert detected (allow in tests)
]

[tool.ruff.lint.per-file-ignores]
"*/migrations/*.py" = ["ALL"]
"*/tests/*.py" = ["S101", "ARG"]
"*/settings/*.py" = ["F405"]
"__init__.py" = ["F401"]

[tool.ruff.lint.isort]
known-first-party = ["config", "apps"]

# Black Configuration
[tool.black]
line-length = 120
target-version = ['py312']
include = '\.pyi?$'
exclude = '''
/(
    \.git
  | __pycache__
  | \.venv
  | venv
  | migrations
  | build
  | dist
)/
'''

# Mypy Configuration (Type Checking)
[tool.mypy]
python_version = "3.12"
plugins = ["mypy_django_plugin.main"]
strict = true
warn_return_any = true
warn_unused_configs = true
disallow_untyped_defs = true
disallow_any_generics = true
check_untyped_defs = true
no_implicit_reexport = true
warn_redundant_casts = true
warn_unused_ignores = true
warn_no_return = true
follow_imports = "normal"
ignore_missing_imports = true

[[tool.mypy.overrides]]
module = "*.migrations.*"
ignore_errors = true

[[tool.mypy.overrides]]
module = "*.tests.*"
disallow_untyped_defs = false

[tool.django-stubs]
django_settings_module = "config.settings.dev"

# Pytest Configuration
[tool.pytest.ini_options]
DJANGO_SETTINGS_MODULE = "config.settings.test"
python_files = ["test_*.py", "*_test.py", "tests.py"]
python_classes = ["Test*"]
python_functions = ["test_*"]
addopts = [
    "--cov=apps",
    "--cov-report=html",
    "--cov-report=term-missing:skip-covered",
    "--cov-fail-under=80",
    "--reuse-db",
    "--nomigrations",
    "-n", "auto",  # Parallel testing
    "-v",
]
testpaths = ["apps"]

[tool.coverage.run]
source = ["apps"]
omit = [
    "*/migrations/*",
    "*/tests/*",
    "*/.venv/*",
    "*/venv/*",
]

[tool.coverage.report]
fail_under = 80
show_missing = true
skip_covered = true
exclude_lines = [
    "pragma: no cover",
    "def __repr__",
    "raise AssertionError",
    "raise NotImplementedError",
    "if __name__ == .__main__.:",
    "if TYPE_CHECKING:",
]
```

### 3.2 Install dependencies with uv
```bash
cd backend

# Sync all dependencies (including dev)
uv sync --all-groups

# This creates uv.lock file automatically
```

### 3.3 Delete old requirements files
```bash
cd backend
rm requirements.txt
rm requirements-dev.txt  # if it exists
```

### 3.4 Update .gitignore
Make sure `.venv/` is ignored (uv's venv location):

**File:** `backend/.gitignore`

Add these lines if not present:
```gitignore
# Virtual Environment
venv/
.venv/
ENV/
```

---

## STEP 4: Add Pre-commit Hooks

### 4.1 Install pre-commit
```bash
uv add --dev pre-commit
```

### 4.2 Create .pre-commit-config.yaml

**File:** `backend/.pre-commit-config.yaml`

```yaml
# Pre-commit hooks for HouseHeld backend
# Run: pre-commit install
# Run manually: pre-commit run --all-files

default_language_version:
  python: python3.12

repos:
  # Ruff - Fast Python linter
  - repo: https://github.com/astral-sh/ruff-pre-commit
    rev: v0.4.4
    hooks:
      # Linter
      - id: ruff
        args: [--fix, --exit-non-zero-on-fix]
      # Formatter
      - id: ruff-format

  # MyPy - Static type checker
  - repo: https://github.com/pre-commit/mirrors-mypy
    rev: v1.10.0
    hooks:
      - id: mypy
        additional_dependencies:
          - django-stubs>=5.0.0
          - types-python-dateutil
          - types-pytz
        args: [--config-file=pyproject.toml]

  # Django-specific checks
  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: v4.5.0
    hooks:
      - id: check-yaml
      - id: check-json
      - id: check-added-large-files
        args: ['--maxkb=1000']
      - id: check-merge-conflict
      - id: trailing-whitespace
      - id: end-of-file-fixer
      - id: check-case-conflict
      - id: detect-private-key

  # Secret scanning with Gitleaks
  - repo: https://github.com/gitleaks/gitleaks
    rev: v8.18.2
    hooks:
      - id: gitleaks

  # Python-specific checks
  - repo: https://github.com/pre-commit/pygrep-hooks
    rev: v1.10.0
    hooks:
      - id: python-no-eval
      - id: python-no-log-warn
      - id: python-check-blanket-noqa

# Exclude patterns
exclude: |
  (?x)^(
      .*/migrations/.*|
      .*/tests/.*fixtures.*
  )$
```

### 4.3 Install pre-commit hooks
```bash
cd backend

# Install the git hooks
uv run pre-commit install

# Test it works
uv run pre-commit run --all-files
```

---

## STEP 5: Add Gitleaks Configuration

### 5.1 Create gitleaks.toml

**File:** `backend/gitleaks.toml`

```toml
# Gitleaks Configuration for HouseHeld
# Prevents secrets from being committed

title = "HouseHeld Gitleaks Configuration"

[extend]
useDefault = true

# Django-specific patterns
[[rules]]
id = "django-secret-key"
description = "Django Secret Key"
regex = '''SECRET_KEY\s*=\s*['"][^'"]{20,}['"]'''
keywords = ["SECRET_KEY"]

[[rules]]
id = "django-debug-true"
description = "Django DEBUG=True in production files"
regex = '''DEBUG\s*=\s*True'''
path = '''settings/prod\.py'''

# Database URLs
[[rules]]
id = "database-url"
description = "Database connection string"
regex = '''postgres://[a-zA-Z0-9_]+:[a-zA-Z0-9_@.]+'''

# AWS Keys
[[rules]]
id = "aws-access-key"
description = "AWS Access Key ID"
regex = '''AKIA[0-9A-Z]{16}'''

# Stripe Keys
[[rules]]
id = "stripe-secret-key"
description = "Stripe Secret Key"
regex = '''sk_(test|live)_[0-9a-zA-Z]{24,}'''

[[rules]]
id = "stripe-webhook-secret"
description = "Stripe Webhook Secret"
regex = '''whsec_[0-9a-zA-Z]{32,}'''

# Firebase Service Account
[[rules]]
id = "firebase-service-account"
description = "Firebase Service Account Private Key"
regex = '''"private_key":\s*"-----BEGIN PRIVATE KEY-----'''

# Sentry DSN
[[rules]]
id = "sentry-dsn"
description = "Sentry DSN"
regex = '''https://[a-f0-9]{32}@[a-z0-9]+\.ingest\.sentry\.io/[0-9]+'''

# Cloudinary URL
[[rules]]
id = "cloudinary-url"
description = "Cloudinary URL with credentials"
regex = '''cloudinary://[0-9]+:[a-zA-Z0-9_-]+@[a-zA-Z0-9_-]+'''

# Allowlist (paths to ignore)
[allowlist]
paths = [
  '''.env.example''',
  '''.env.template''',
  '''docs/''',
]

# Regexes to ignore
regexes = [
  '''SECRET_KEY\s*=\s*env\(['"]SECRET_KEY['"]\)''',  # Allow env variable reads
  '''SECRET_KEY\s*=\s*os\.environ''',                # Allow os.environ reads
]
```

### 5.2 Test gitleaks
```bash
cd backend

# Scan for secrets
gitleaks detect --source . --verbose

# Should see: "No leaks detected!"
```

---

## STEP 6: Create Makefile

### 6.1 Create Makefile

**File:** `backend/Makefile`

```makefile
# HouseHeld Backend Makefile
# Benmore standard commands

.PHONY: help install dev test test-cov check-all lint format type-check clean migrate migrations shell createsuperuser

# Colors for output
RED := \033[0;31m
GREEN := \033[0;32m
YELLOW := \033[1;33m
NC := \033[0m # No Color

help: ## Show this help message
	@echo "$(GREEN)HouseHeld Backend - Available Commands$(NC)"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  $(YELLOW)%-20s$(NC) %s\n", $$1, $$2}'

install: ## Install all dependencies
	@echo "$(GREEN)Installing dependencies...$(NC)"
	uv sync --all-groups
	uv run pre-commit install
	@echo "$(GREEN)✓ Dependencies installed$(NC)"

dev: ## Start development server
	@echo "$(GREEN)Starting development server...$(NC)"
	uv run python manage.py runserver

test: ## Run tests
	@echo "$(GREEN)Running tests...$(NC)"
	uv run pytest

test-cov: ## Run tests with coverage report
	@echo "$(GREEN)Running tests with coverage...$(NC)"
	uv run pytest --cov --cov-report=html --cov-report=term-missing

test-fast: ## Run tests in parallel (fast mode)
	@echo "$(GREEN)Running tests in parallel...$(NC)"
	uv run pytest -n auto

check-all: ## Run all quality checks (lint + format + type + test)
	@echo "$(GREEN)Running all quality checks...$(NC)"
	@echo ""
	@echo "$(YELLOW)1/4 Linting...$(NC)"
	@uv run ruff check .
	@echo "$(GREEN)✓ Linting passed$(NC)"
	@echo ""
	@echo "$(YELLOW)2/4 Formatting...$(NC)"
	@uv run ruff format --check .
	@echo "$(GREEN)✓ Format check passed$(NC)"
	@echo ""
	@echo "$(YELLOW)3/4 Type checking...$(NC)"
	@uv run mypy .
	@echo "$(GREEN)✓ Type checking passed$(NC)"
	@echo ""
	@echo "$(YELLOW)4/4 Tests...$(NC)"
	@uv run pytest --quiet
	@echo "$(GREEN)✓ Tests passed$(NC)"
	@echo ""
	@echo "$(GREEN)━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━$(NC)"
	@echo "$(GREEN)✓ All checks passed!$(NC)"
	@echo "$(GREEN)━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━$(NC)"

lint: ## Run linter
	@echo "$(GREEN)Running linter...$(NC)"
	uv run ruff check .

lint-fix: ## Run linter and fix issues
	@echo "$(GREEN)Running linter with auto-fix...$(NC)"
	uv run ruff check --fix .

format: ## Format code
	@echo "$(GREEN)Formatting code...$(NC)"
	uv run ruff format .

format-check: ## Check code formatting
	@echo "$(GREEN)Checking code formatting...$(NC)"
	uv run ruff format --check .

type-check: ## Run type checker
	@echo "$(GREEN)Running type checker...$(NC)"
	uv run mypy .

secrets-scan: ## Scan for secrets
	@echo "$(GREEN)Scanning for secrets...$(NC)"
	gitleaks detect --source . --verbose

migrate: ## Run database migrations
	@echo "$(GREEN)Running migrations...$(NC)"
	uv run python manage.py migrate

migrations: ## Create new migrations
	@echo "$(GREEN)Creating migrations...$(NC)"
	uv run python manage.py makemigrations

shell: ## Start Django shell
	@echo "$(GREEN)Starting Django shell...$(NC)"
	uv run python manage.py shell

createsuperuser: ## Create superuser
	@echo "$(GREEN)Creating superuser...$(NC)"
	uv run python manage.py createsuperuser

clean: ## Clean cache and temporary files
	@echo "$(GREEN)Cleaning cache and temporary files...$(NC)"
	find . -type d -name "__pycache__" -exec rm -rf {} + 2>/dev/null || true
	find . -type f -name "*.pyc" -delete
	find . -type f -name "*.pyo" -delete
	find . -type f -name ".coverage" -delete
	rm -rf htmlcov/
	rm -rf .pytest_cache/
	rm -rf .mypy_cache/
	rm -rf .ruff_cache/
	@echo "$(GREEN)✓ Cleaned$(NC)"

pre-commit: ## Run pre-commit hooks on all files
	@echo "$(GREEN)Running pre-commit hooks...$(NC)"
	uv run pre-commit run --all-files

deploy-check: ## Check if ready for deployment
	@echo "$(GREEN)Running deployment checks...$(NC)"
	uv run python manage.py check --deploy
	@echo "$(GREEN)✓ Deployment checks passed$(NC)"
```

### 6.2 Test Makefile
```bash
cd backend

# This should show all available commands
make help

# Try a command
make lint
```

---

## STEP 7: Update GitHub Actions

### 7.1 Update backend workflow

**File:** `.github/workflows/backend-checks.yml`

```yaml
name: Backend CI Checks

on:
  pull_request:
    branches: [main, develop]
    paths:
      - 'backend/**'
      - '.github/workflows/backend-checks.yml'
  push:
    branches: [main, develop]
    paths:
      - 'backend/**'

jobs:
  quality-checks:
    runs-on: ubuntu-latest

    defaults:
      run:
        working-directory: ./backend

    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Setup Python
        uses: actions/setup-python@v5
        with:
          python-version: '3.12'

      - name: Install uv
        run: curl -LsSf https://astral.sh/uv/install.sh | sh

      - name: Add uv to PATH
        run: echo "$HOME/.cargo/bin" >> $GITHUB_PATH

      - name: Install dependencies
        run: uv sync --all-groups

      - name: Run Ruff linting
        run: uv run ruff check .

      - name: Run Ruff formatting check
        run: uv run ruff format --check .

      - name: Run MyPy type checking
        run: uv run mypy .

      - name: Scan for secrets with Gitleaks
        uses: gitleaks/gitleaks-action@v2
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}

  test:
    runs-on: ubuntu-latest

    defaults:
      run:
        working-directory: ./backend

    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_USER: househeld_test
          POSTGRES_PASSWORD: test_password
          POSTGRES_DB: househeld_test
        ports:
          - 5432:5432
        options: >-
          --health-cmd pg_isready
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5

      redis:
        image: redis:7
        ports:
          - 6379:6379
        options: >-
          --health-cmd "redis-cli ping"
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5

    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Setup Python
        uses: actions/setup-python@v5
        with:
          python-version: '3.12'

      - name: Install uv
        run: curl -LsSf https://astral.sh/uv/install.sh | sh

      - name: Add uv to PATH
        run: echo "$HOME/.cargo/bin" >> $GITHUB_PATH

      - name: Install dependencies
        run: uv sync --all-groups

      - name: Run migrations
        env:
          DATABASE_URL: postgresql://househeld_test:test_password@localhost:5432/househeld_test
          DJANGO_SETTINGS_MODULE: config.settings.test
          SECRET_KEY: test-secret-key-for-ci-only
        run: uv run python manage.py migrate

      - name: Run tests with coverage
        env:
          DATABASE_URL: postgresql://househeld_test:test_password@localhost:5432/househeld_test
          DJANGO_SETTINGS_MODULE: config.settings.test
          SECRET_KEY: test-secret-key-for-ci-only
          CELERY_BROKER_URL: redis://localhost:6379/0
        run: uv run pytest --cov --cov-report=xml --cov-report=term

      - name: Upload coverage to Codecov
        uses: codecov/codecov-action@v4
        with:
          files: ./backend/coverage.xml
          flags: backend
```

### 7.2 Keep mobile workflow as-is

Mobile workflow doesn't need changes since it's already correct.

---

## STEP 8: Update Environment Variables

### 8.1 Update backend/.env.example

**File:** `backend/.env.example`

```bash
# Django Settings
DEBUG=True
SECRET_KEY=your-secret-key-here-generate-with-python-secrets
DJANGO_SETTINGS_MODULE=config.settings.dev
ALLOWED_HOSTS=localhost,127.0.0.1,*.digitalocean.app

# Database (PostgreSQL)
DATABASE_URL=postgresql://user:password@localhost:5432/househeld_dev

# Cloudinary (Photo Storage)
CLOUDINARY_URL=cloudinary://api_key:api_secret@cloud_name
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret

# Stripe (Payments)
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_ID_MONTHLY=price_...
STRIPE_PRICE_ID_ANNUAL=price_...

# Firebase Cloud Messaging (Push Notifications)
FIREBASE_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"..."}
FIREBASE_PROJECT_ID=your-project-id

# Sentry (Error Tracking)
SENTRY_DSN=https://...@sentry.io/...
SENTRY_ENVIRONMENT=development

# Celery (Task Queue)
CELERY_BROKER_URL=redis://localhost:6379/0
CELERY_RESULT_BACKEND=redis://localhost:6379/0

# CORS Settings
CORS_ALLOWED_ORIGINS=http://localhost:19000,http://localhost:19001,exp://localhost:19000

# JWT Settings
JWT_ACCESS_TOKEN_LIFETIME_MINUTES=15
JWT_REFRESH_TOKEN_LIFETIME_DAYS=7

# Email (for COPPA consent notifications - optional in dev)
EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USE_TLS=True
EMAIL_HOST_USER=your-email@example.com
EMAIL_HOST_PASSWORD=your-app-password

# Payment Website URL
PAYMENT_WEBSITE_URL=http://localhost:8001
```

### 8.2 Update your .env file (if you have one)

Update `DJANGO_SETTINGS_MODULE` if you've created a `.env`:
```bash
DJANGO_SETTINGS_MODULE=config.settings.dev
```

---

## STEP 9: Add Design Token Placeholders

### 9.1 Create mobile/src/constants/colors.ts

**File:** `mobile/src/constants/colors.ts`

```typescript
/**
 * HouseHeld Color Tokens
 *
 * TODO: Define final values in Design Kit Workshop (Phase 0, Week 1-2)
 * Workshop with client (Bryson) to determine:
 * - Brand colors (primary, secondary, accent)
 * - System colors (success, warning, error, info)
 * - Neutral scale (background, text, borders)
 * - Gamification colors (XP, badges, streaks, levels)
 */

export const Colors = {
  // Primary Brand Colors (PLACEHOLDER - Update after design workshop)
  primary: '#60a5fa',        // Blue - main brand color
  primaryDark: '#3b82f6',    // Darker blue for pressed states
  primaryLight: '#93c5fd',   // Lighter blue for subtle UI

  // Secondary Colors (PLACEHOLDER)
  secondary: '#8b5cf6',      // Purple - secondary actions
  secondaryDark: '#7c3aed',
  secondaryLight: '#a78bfa',

  // Gamification Colors (PLACEHOLDER)
  xp: {
    green: '#10b981',        // XP earned
    background: '#ecfdf5',   // XP display background
    border: '#6ee7b7',       // XP progress bar
  },

  badge: {
    common: '#9ca3af',       // Gray - Common tier
    uncommon: '#10b981',     // Green - Uncommon tier
    rare: '#3b82f6',         // Blue - Rare tier
    epic: '#8b5cf6',         // Purple - Epic tier
    elite: '#f59e0b',        // Orange - Elite tier
    legendary: '#eab308',    // Gold - Legendary tier
    mythic: '#ef4444',       // Red - Mythic tier
    ultimate: '#ec4899',     // Pink - Ultimate tier
  },

  streak: {
    active: '#f59e0b',       // Orange - Active streak
    inactive: '#9ca3af',     // Gray - Broken streak
    fire: '#ef4444',         // Red - Fire icon for streaks
  },

  level: {
    progress: '#10b981',     // Green - Level progress bar
    background: '#f3f4f6',   // Gray - Progress bar background
  },

  // System Colors (PLACEHOLDER)
  success: '#22c55e',        // Green - Success states
  warning: '#f59e0b',        // Amber - Warning states
  error: '#ef4444',          // Red - Error states
  info: '#3b82f6',           // Blue - Info states

  // Neutral Colors (PLACEHOLDER)
  background: '#ffffff',     // White - Main background
  surface: '#f9fafb',        // Light gray - Card backgrounds
  surfaceHover: '#f3f4f6',   // Slightly darker for hover

  text: {
    primary: '#111827',      // Near black - Main text
    secondary: '#6b7280',    // Gray - Secondary text
    tertiary: '#9ca3af',     // Light gray - Tertiary text
    inverse: '#ffffff',      // White - Text on dark backgrounds
  },

  border: {
    light: '#f3f4f6',        // Very light gray
    default: '#e5e7eb',      // Light gray - Default borders
    strong: '#d1d5db',       // Medium gray - Strong borders
  },

  // Chore-specific Colors (PLACEHOLDER)
  chore: {
    pending: '#f59e0b',      // Orange - Pending approval
    complete: '#22c55e',     // Green - Completed
    incomplete: '#9ca3af',   // Gray - Not started
    overdue: '#ef4444',      // Red - Past due date
  },

  // Reward Colors (PLACEHOLDER)
  reward: {
    coin: '#eab308',         // Gold - Point/coin icons
    affordable: '#22c55e',   // Green - Can afford
    locked: '#9ca3af',       // Gray - Cannot afford
  },

  // Dark Mode Support (Optional - PLACEHOLDER)
  dark: {
    background: '#111827',
    surface: '#1f2937',
    text: {
      primary: '#f9fafb',
      secondary: '#9ca3af',
    },
    border: {
      default: '#374151',
    },
  },
};

/**
 * Design Workshop Checklist:
 *
 * □ Primary brand color (what blue?)
 * □ Secondary/accent colors
 * □ 8 badge tier colors (must be visually distinct)
 * □ XP/gamification colors
 * □ System colors (success, warning, error)
 * □ Neutral scale (at least 3 shades of gray)
 * □ Dark mode support (yes/no?)
 * □ Accessibility check (WCAG AA contrast ratios)
 */
```

### 9.2 Create mobile/src/constants/typography.ts

**File:** `mobile/src/constants/typography.ts`

```typescript
/**
 * HouseHeld Typography Tokens
 *
 * TODO: Define final values in Design Kit Workshop (Phase 0, Week 1-2)
 */

export const Typography = {
  // Font Families (PLACEHOLDER - Update after design workshop)
  fontFamily: {
    regular: 'System',       // Default system font
    medium: 'System',        // Medium weight
    bold: 'System',          // Bold weight
    // Consider custom fonts like:
    // regular: 'Inter-Regular',
    // medium: 'Inter-Medium',
    // bold: 'Inter-Bold',
  },

  // Font Sizes (PLACEHOLDER - Update after design workshop)
  fontSize: {
    xs: 12,
    sm: 14,
    base: 16,
    lg: 18,
    xl: 20,
    '2xl': 24,
    '3xl': 30,
    '4xl': 36,
    '5xl': 48,
  },

  // Line Heights (PLACEHOLDER)
  lineHeight: {
    tight: 1.2,
    normal: 1.5,
    relaxed: 1.75,
  },

  // Font Weights (PLACEHOLDER)
  fontWeight: {
    normal: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
  },

  // Letter Spacing (PLACEHOLDER)
  letterSpacing: {
    tight: -0.5,
    normal: 0,
    wide: 0.5,
  },
};

/**
 * Design Workshop Checklist:
 *
 * □ Font family selection (System font or custom like Inter, Poppins?)
 * □ Font size scale (8-point scale is common)
 * □ Line height ratios
 * □ Font weight variants available
 * □ Letter spacing adjustments
 * □ iOS vs Android font rendering considerations
 */
```

### 9.3 Create mobile/src/constants/spacing.ts

**File:** `mobile/src/constants/spacing.ts`

```typescript
/**
 * HouseHeld Spacing Tokens
 *
 * TODO: Define final values in Design Kit Workshop (Phase 0, Week 1-2)
 */

export const Spacing = {
  // Spacing Scale (PLACEHOLDER - Update after design workshop)
  // Common options: 4px base, 8px base
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  '2xl': 40,
  '3xl': 48,
  '4xl': 64,

  // Border Radius (PLACEHOLDER)
  radius: {
    none: 0,
    sm: 4,
    md: 8,
    lg: 12,
    xl: 16,
    full: 9999,
  },

  // Shadow/Elevation (PLACEHOLDER)
  shadow: {
    none: {},
    sm: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 2,
      elevation: 1,
    },
    md: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 3,
    },
    lg: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.15,
      shadowRadius: 8,
      elevation: 5,
    },
  },
};

/**
 * Design Workshop Checklist:
 *
 * □ Base spacing unit (4px or 8px?)
 * □ Spacing scale (how many steps?)
 * □ Border radius values (sharp or rounded?)
 * □ Shadow/elevation system
 * □ Consistent padding/margin usage
 */
```

### 9.4 Create mobile/src/constants/index.ts

**File:** `mobile/src/constants/index.ts`

```typescript
/**
 * HouseHeld Design Tokens
 * Central export for all design constants
 */

export { Colors } from './colors';
export { Typography } from './typography';
export { Spacing } from './spacing';

// Usage example:
// import { Colors, Typography, Spacing } from '@constants';
```

---

## STEP 10: Update README Files

### 10.1 Update backend/README.md

**File:** `backend/README.md`

```markdown
# HouseHeld Backend

Django REST Framework API for HouseHeld family chore management app.

## Tech Stack

- **Django 5.x** + Django REST Framework
- **PostgreSQL 16** database
- **Redis 7** for Celery task queue
- **uv** for package management (Benmore standard)
- **Ruff** for linting and formatting
- **MyPy** for type checking
- **pytest** for testing

## Quick Start

### Prerequisites
- Python 3.12+
- PostgreSQL 16+
- Redis 7+
- uv (install: `curl -LsSf https://astral.sh/uv/install.sh | sh`)

### Setup

```bash
# Install dependencies
make install

# Copy environment variables
cp .env.example .env
# Edit .env with your configuration

# Run migrations
make migrate

# Create superuser
make createsuperuser

# Start development server
make dev
```

## Development Commands

See all available commands:
```bash
make help
```

Common commands:
```bash
make dev          # Start development server
make test         # Run tests
make test-cov     # Run tests with coverage
make check-all    # Run all quality checks
make lint         # Run linter
make format       # Format code
make type-check   # Run type checker
```

## Project Structure

```
backend/
├── config/                 # Django project settings
│   ├── settings/
│   │   ├── base.py        # Shared settings
│   │   ├── dev.py         # Development
│   │   ├── prod.py        # Production
│   │   └── test.py        # Testing
│   ├── urls.py
│   ├── wsgi.py
│   └── celery.py
├── apps/                   # Django applications
│   ├── users/             # Authentication, profiles
│   ├── chores/            # Chore management
│   ├── gamification/      # XP, badges, levels
│   ├── rewards/           # Reward shop
│   ├── notifications/     # Push notifications
│   └── subscriptions/     # Stripe payments
├── templates/             # Django templates
├── static/                # Static files
├── manage.py
├── pyproject.toml         # Dependencies + config
├── Makefile               # Standard commands
└── .pre-commit-config.yaml
```

## Testing

```bash
# Run all tests
make test

# Run with coverage
make test-cov

# Run in parallel (fast)
make test-fast

# Run specific test
uv run pytest apps/users/tests/test_models.py
```

## Code Quality

All quality checks:
```bash
make check-all
```

Individual checks:
```bash
make lint         # Ruff linting
make format       # Ruff formatting
make type-check   # MyPy type checking
```

## Pre-commit Hooks

Hooks run automatically on every commit:
```bash
# Install hooks
uv run pre-commit install

# Run manually
uv run pre-commit run --all-files
```

## Environment Variables

See `.env.example` for all required environment variables.

Key variables:
- `DJANGO_SETTINGS_MODULE` - Settings module to use
- `DATABASE_URL` - PostgreSQL connection string
- `REDIS_URL` - Redis connection string
- `SECRET_KEY` - Django secret key
- `SENTRY_DSN` - Error tracking

## Deployment

Check deployment readiness:
```bash
make deploy-check
```

## API Documentation

When server is running:
- Swagger UI: http://localhost:8000/api/docs/
- ReDoc: http://localhost:8000/api/redoc/
- OpenAPI Schema: http://localhost:8000/api/schema/
```

### 10.2 Update root README.md

Update the root README to reflect new structure:

**File:** `README.md`

Find and replace:
- `househeld/` → `config/`
- `pip install` → `make install` (in backend section)
- Add Makefile commands

---

## STEP 11: Verification & Testing

### 11.1 Run complete verification

```bash
cd backend

# 1. Check all imports work
python manage.py check

# 2. Run all quality checks
make check-all

# 3. Run tests
make test

# 4. Check secrets
make secrets-scan

# 5. Try pre-commit hooks
make pre-commit
```

### 11.2 Test development workflow

```bash
cd backend

# Start dev server
make dev

# In another terminal, test API
curl http://localhost:8000/api/
```

### 11.3 Test migrations

```bash
cd backend

# Run migrations
make migrate

# Create superuser
make createsuperuser

# Access admin
# Go to http://localhost:8000/admin/
```

---

## STEP 12: Commit Changes

### 12.1 Review changes
```bash
# From repository root
git status
git diff
```

### 12.2 Commit refactor
```bash
git add .
git commit -m "refactor: migrate to Benmore standards

- Rename househeld/ → config/ for consistency
- Switch from pip to uv package manager
- Migrate requirements.txt → pyproject.toml
- Add mypy type checking
- Add pre-commit hooks
- Add gitleaks secret scanning
- Add Makefile with standard commands
- Update GitHub Actions to use uv
- Change line length to 120 (Benmore standard)
- Add parallel testing with pytest-xdist

Follows Benmore Development Standards v1.0
Passes Project Audit checklist

BREAKING CHANGE: All imports from 'househeld' must change to 'config'"
```

### 12.3 Push and create PR
```bash
git push origin refactor/benmore-compliance

# Create PR on GitHub
gh pr create --title "Refactor: Benmore Standards Compliance" \
  --body "Migrates project to full Benmore development standards.

## Changes
- ✅ config/ directory (Benmore standard)
- ✅ uv package manager
- ✅ pyproject.toml with full configuration
- ✅ mypy + django-stubs
- ✅ pre-commit hooks
- ✅ gitleaks
- ✅ Makefile
- ✅ Line length 120
- ✅ Updated GitHub Actions

## Verification
- ✅ `make check-all` passes
- ✅ All tests pass
- ✅ Pre-commit hooks work
- ✅ No secrets detected

## Breaking Changes
All imports change from `househeld` to `config`

Closes #[issue-number if applicable]"
```

---

## ROLLBACK INSTRUCTIONS

If something goes wrong, rollback:

```bash
# Discard all changes
git checkout develop
git branch -D refactor/benmore-compliance

# Restore from backup
cd backend
git restore .
cp .env.backup .env
```

---

## POST-REFACTOR CHECKLIST

After merging to develop:

- [ ] Update all team members
- [ ] Update documentation
- [ ] Verify CI/CD pipeline passes
- [ ] Test on staging environment
- [ ] Update onboarding docs
- [ ] Schedule design kit workshop with client
- [ ] Confirm DigitalOcean setup
- [ ] Confirm Firebase setup
- [ ] Confirm Cloudinary setup
- [ ] Confirm Stripe setup
- [ ] Confirm Sentry setup

---

## PHASE 0 COMPLETION CHECKLIST

Phase 0 is complete when ALL of these are done:

### Code Setup
- [ ] GitHub repo with branch protection configured
- [ ] CI/CD pipeline operational (GitHub Actions passing)
- [ ] React Native (Expo) project initialized
- [ ] Django project scaffolded with config/ directory
- [ ] uv package manager installed and working
- [ ] pyproject.toml with all dependencies
- [ ] Pre-commit hooks installed
- [ ] Gitleaks configured
- [ ] Makefile with standard commands

### Third-Party Services
- [ ] Firebase project created
- [ ] Cloudinary account set up
- [ ] Sentry project created
- [ ] DigitalOcean App Platform configured
- [ ] DigitalOcean Managed PostgreSQL provisioned
- [ ] Staging environment deployed

### Design Kit Workshop (Client Responsibility)
- [ ] Workshop scheduled with client (Bryson)
- [ ] Brand colors defined
- [ ] Typography scale defined
- [ ] Spacing system defined
- [ ] Icon set selected
- [ ] Component style direction documented
- [ ] Design tokens files updated with final values
- [ ] Design tokens documented in docs/DESIGN_TOKENS.md

### Apple/Google Enrollment
- [ ] Apple Developer Program enrolled ($99/year)
- [ ] Google Play Developer Account created ($25 one-time)
- [ ] Developer accounts shared with team

### Verification
- [ ] `make check-all` passes
- [ ] All tests pass
- [ ] Pre-commit hooks work
- [ ] Gitleaks scan passes
- [ ] Django deployment check passes
- [ ] Staging deployment successful
- [ ] EAS Build producing dev builds

### Deliverable
> "Deployed skeleton project + design tokens + CI/CD operational"

- [ ] Skeleton deployed to staging ✓
- [ ] Design tokens file created ✓ (values filled after workshop)
- [ ] CI/CD operational ✓

---

## DESIGN KIT WORKSHOP GUIDE

### Before Workshop

**Prepare:**
1. Review competitor apps (show Bryson examples)
2. Prepare mood board of UI styles
3. Have color palette tools ready
4. Have font pairing examples ready

### During Workshop (1-2 hours)

**Agenda:**

1. **Brand Colors (20 min)**
   - Primary brand color (main blue?)
   - Secondary/accent colors
   - What emotion should the app convey?
   - Show examples from competitor apps

2. **Typography (15 min)**
   - Font family (system fonts or custom?)
   - Should feel: playful vs. professional?
   - Test on device

3. **Spacing & Layout (10 min)**
   - Tight vs. spacious
   - Show examples with different spacing

4. **Gamification Style (15 min)**
   - Badge tier colors (must be distinct!)
   - XP bar style
   - How "game-like" should it feel?

5. **Component Style (15 min)**
   - Border radius (sharp vs. rounded)
   - Shadows/elevation
   - Button styles

6. **Icon Set (10 min)**
   - Outlined vs. filled
   - Pick icon library

**Tools to use:**
- Figma/Canva for quick mockups
- Coolors.co for color palettes
- Google Fonts for typography
- Show examples on actual phone

### After Workshop

1. **Document decisions**
   ```bash
   # Create design tokens doc
   touch docs/DESIGN_TOKENS.md
   ```

2. **Update token files**
   ```typescript
   // mobile/src/constants/colors.ts
   export const Colors = {
     primary: '#[actual-hex]',  // From workshop
     // ... etc
   };
   ```

3. **Share with team**
   - Update README with design decisions
   - Share in team Slack/chat
   - Update Figma if using

---

## TROUBLESHOOTING

### "ModuleNotFoundError: No module named 'househeld'"

You missed updating an import. Search for remaining references:
```bash
cd backend
grep -r "from househeld" --include="*.py"
grep -r "import househeld" --include="*.py"
```

Replace all with `config`.

### "uv: command not found"

Install uv:
```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Restart terminal or run:
```bash
source $HOME/.cargo/env
```

### Pre-commit hooks failing

Run manually to see detailed errors:
```bash
uv run pre-commit run --all-files --verbose
```

Fix issues and try again.

### MyPy errors everywhere

MyPy is strict by default. You can:

1. **Fix issues** (recommended)
2. **Add type: ignore comments** for now
3. **Disable strict mode temporarily**

To disable strict temporarily:
```toml
# pyproject.toml
[tool.mypy]
strict = false  # Change to false temporarily
```

### Tests failing after refactor

Check DJANGO_SETTINGS_MODULE:
```bash
# Should be config.settings.test, not househeld.settings.test
DJANGO_SETTINGS_MODULE=config.settings.test uv run pytest
```

---

## NEXT STEPS AFTER REFACTOR

1. **Merge refactor PR** to develop
2. **Schedule design kit workshop** with client
3. **Begin Phase 1** - Mobile Prototype (Weeks 3-7)
   - Sprint M1: Auth + Profiles + Home (1.5 weeks)
   - Sprint M2: Chores + Calendar (1.5 weeks)
   - Sprint M3: Rewards + Gamification (1 week)
   - Sprint M4: Admin + Notifications (1 week)

---

## SUPPORT

**Questions?**
- Check Benmore Dev Standards doc
- Ask in team chat
- Create GitHub issue

**Common Commands:**
```bash
make help         # Show all commands
make check-all    # Run all checks
make test         # Run tests
make dev          # Start dev server
```

---

**End of Refactor Guide**

Phase 0 setup complete! Ready for design workshop and Phase 1 development. 🚀
