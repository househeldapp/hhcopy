# Benmore Development Standards

**Comprehensive Development, Deployment & Quality Standards**

**Version:** 1.0
**Last Updated:** February 2026
**Maintained by:** Benmore Development Team

> This document consolidates all development standards, checklists, and best practices for Benmore projects. Use this as your single source of truth for project audits, onboarding, and quality assurance.

---

## Table of Contents

1. [Overview](#overview)
2. [Django Production Standards](#django-production-standards)
3. [Development Workflow Standards](#development-workflow-standards)
4. [Deployment Standards](#deployment-standards)
5. [Code Review Standards](#code-review-standards)
6. [Developer Toolkit Requirements](#developer-toolkit-requirements)
7. [CI/CD & Automation Standards](#cicd--automation-standards)
8. [Security Standards](#security-standards)
9. [Testing Standards](#testing-standards)
10. [Documentation Standards](#documentation-standards)
11. [Master Audit Checklist](#master-audit-checklist)
12. [Verification Commands](#verification-commands)

---

## Overview

### Purpose

This document provides:
- **Unified standards** across all Benmore projects
- **Audit checklists** to verify project compliance
- **Verification commands** to test implementation
- **Success metrics** for production readiness

### Core Principles

1. **Fast Feedback** - All checks run locally in <30 seconds
2. **Automated Gates** - Catch issues before code review/CI
3. **Zero Manual Quality Checks** - Everything is automated
4. **Modern Tooling** - Use industry-leading tools
5. **Production Confidence** - Ship fast without breaking things

### Technology Stack Standards

#### Required Tools
- **Package Manager:** `uv` (Python), `npm`/`pnpm` (Node.js)
- **Linting/Formatting:** `ruff` (Python), `prettier` (JavaScript/TypeScript)
- **Type Checking:** `mypy` (Python), `tsc` (TypeScript)
- **Testing:** `pytest` (Python), `jest`/`vitest` (JavaScript)
- **Security:** `gitleaks` (secret scanning)
- **Containers:** Docker with multi-stage builds
- **CI/CD:** GitHub Actions
- **Monitoring:** Sentry

#### Recommended Tools
- **Terminal:** ghostty
- **Version Control:** GitHub CLI (`gh`)
- **API Documentation:** drf-spectacular (Django)
- **Pre-commit Hooks:** pre-commit framework

---

## Django Production Standards

### 1. Package Management with uv

#### Requirements
- [ ] `uv` installed (version ≥0.4.0)
- [ ] `pyproject.toml` configured with all dependencies
- [ ] `uv.lock` file committed to repository
- [ ] Virtual environment using `uv venv`
- [ ] All dependencies installed via `uv add`

#### Verification
```bash
uv --version                      # Should show ≥0.4.0
uv sync --all-groups              # Should install successfully
test -f pyproject.toml            # Should exist
test -f uv.lock                   # Should exist
```

#### Success Criteria
✅ `uv sync` completes in <10 seconds
✅ No pip/poetry/pipenv legacy files
✅ Dependencies properly grouped (dev, test, production)

---

### 2. Code Quality Setup

#### Requirements - Ruff (Linting & Formatting)
- [ ] `ruff` installed via `uv add --dev ruff`
- [ ] `pyproject.toml` contains ruff configuration
- [ ] Line length set to 120 characters
- [ ] Django-specific rules enabled (DJ prefix)
- [ ] Security rules enabled (S prefix from bandit)

#### Requirements - Mypy (Type Checking)
- [ ] `mypy` installed via `uv add --dev mypy`
- [ ] `django-stubs` installed for type hints
- [ ] `pyproject.toml` contains mypy configuration
- [ ] Strict mode enabled
- [ ] Migration files excluded from type checking

#### Verification
```bash
uv run ruff check .               # Should pass or show fixable issues
uv run ruff format .              # Should format code
uv run mypy .                     # Should pass type checks
```

#### Configuration Example (pyproject.toml)
```toml
[tool.ruff]
line-length = 120
target-version = "py311"

[tool.ruff.lint]
select = ["E", "W", "F", "I", "N", "UP", "B", "C4", "DJ", "SIM", "ARG", "S"]
ignore = ["E501", "B008", "S101"]

[tool.ruff.lint.per-file-ignores]
"*/migrations/*.py" = ["ALL"]
"*/tests/*.py" = ["S101", "ARG"]

[tool.mypy]
python_version = "3.11"
plugins = ["mypy_django_plugin.main"]
strict = true
warn_return_any = true
```

#### Success Criteria
✅ Ruff linting passes in <5 seconds
✅ Code formatting automated
✅ Type checking covers 90%+ of codebase
✅ No manual code quality checks needed

---

### 3. Testing Infrastructure

#### Requirements - Pytest Configuration
- [ ] `pytest` installed with plugins (pytest-django, pytest-cov, pytest-xdist)
- [ ] `tests/` directory exists with `conftest.py`
- [ ] Test settings file created (`config/settings/test.py`)
- [ ] Coverage configuration in `pyproject.toml`
- [ ] Coverage target ≥80% configured
- [ ] Parallel testing enabled (`-n auto`)

#### Verification
```bash
uv run pytest                     # Should run all tests
uv run pytest --cov               # Should show coverage report
uv run pytest -n auto             # Should run tests in parallel
uv run pytest --cov --cov-report=term-missing  # Should show missing lines
```

#### Configuration Example (pyproject.toml)
```toml
[tool.pytest.ini_options]
DJANGO_SETTINGS_MODULE = "config.settings.test"
python_files = ["test_*.py", "*_test.py", "tests.py"]
addopts = [
    "--cov",
    "--cov-report=html",
    "--cov-report=term-missing",
    "--reuse-db",
    "-n", "auto",
]
testpaths = ["tests"]

[tool.coverage.run]
source = ["."]
omit = ["*/migrations/*", "*/tests/*", "*/venv/*", "*/.venv/*"]

[tool.coverage.report]
fail_under = 80
show_missing = true
```

#### Test Structure Requirements
```
project/
├── tests/
│   ├── conftest.py              # Shared fixtures
│   ├── test_models.py           # Model tests
│   ├── test_views.py            # View tests
│   ├── test_api.py              # API endpoint tests
│   └── test_integration.py      # Integration tests
```

#### Success Criteria
✅ Tests run in <60 seconds
✅ Coverage ≥80%
✅ Parallel testing enabled
✅ Test database reused (fast iterations)
✅ No flaky tests

---

### 4. Security Configuration

#### Requirements - Secret Management
- [ ] `django-environ` installed for environment variables
- [ ] `.env.example` exists as template
- [ ] `.env` file in `.gitignore`
- [ ] `gitleaks.toml` configured for secret scanning
- [ ] All secrets loaded from environment variables
- [ ] `SECRET_KEY` generated securely (50+ characters)

#### Requirements - Django Security Settings
- [ ] `DEBUG = False` in production
- [ ] `ALLOWED_HOSTS` configured properly
- [ ] `SECURE_SSL_REDIRECT = True` in production
- [ ] `SECURE_HSTS_SECONDS = 31536000` configured
- [ ] `SESSION_COOKIE_SECURE = True`
- [ ] `CSRF_COOKIE_SECURE = True`

#### Verification
```bash
gitleaks detect --source . --verbose        # Should pass (no secrets)
python manage.py check --deploy             # Should pass all checks
grep -r "SECRET_KEY = " --include="*.py"    # Should only find env reads
test -f .env.example                        # Should exist
grep "\.env$" .gitignore                    # Should be ignored
```

#### .env.example Template
```bash
SECRET_KEY=change-me-to-a-random-50-character-string
DEBUG=False
ALLOWED_HOSTS=localhost,127.0.0.1,yourdomain.com
DATABASE_URL=postgresql://user:password@localhost:5432/dbname
REDIS_URL=redis://localhost:6379/0
SENTRY_DSN=https://your-sentry-dsn@sentry.io/project-id
```

#### Success Criteria
✅ No hardcoded secrets in code
✅ Gitleaks scan passes
✅ Django deployment check passes
✅ All environment variables documented

---

### 5. Django Settings Structure

#### Requirements
- [ ] Settings split into separate files:
  - `config/settings/base.py` (shared)
  - `config/settings/dev.py` (development)
  - `config/settings/prod.py` (production)
  - `config/settings/test.py` (testing)
- [ ] Environment-specific configurations properly isolated
- [ ] Production settings include security headers
- [ ] Test settings use fast password hashers
- [ ] Database connection uses `DATABASE_URL`

#### Directory Structure
```
config/
├── __init__.py
├── settings/
│   ├── __init__.py
│   ├── base.py                  # Shared configuration
│   ├── dev.py                   # Development overrides
│   ├── prod.py                  # Production configuration
│   └── test.py                  # Testing configuration
├── urls.py
├── wsgi.py
└── asgi.py
```

#### Verification
```bash
DJANGO_SETTINGS_MODULE=config.settings.dev python manage.py check
DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py check --deploy
DJANGO_SETTINGS_MODULE=config.settings.test python manage.py check
```

#### Success Criteria
✅ Settings properly split by environment
✅ No duplicate configuration
✅ Production security settings enabled
✅ All settings check commands pass

---

### 6. API Documentation (DRF Projects)

#### Requirements
- [ ] `drf-spectacular` installed
- [ ] Added to `INSTALLED_APPS`
- [ ] `REST_FRAMEWORK['DEFAULT_SCHEMA_CLASS']` configured
- [ ] `SPECTACULAR_SETTINGS` configured
- [ ] API endpoints at `/api/schema/`, `/api/docs/`
- [ ] All viewsets documented with `@extend_schema`

#### Verification
```bash
curl http://localhost:8000/api/schema/ | jq .     # Should return OpenAPI spec
curl -I http://localhost:8000/api/docs/            # Should return 200 OK
```

#### Configuration Example
```python
# settings/base.py
INSTALLED_APPS = [
    'drf_spectacular',
]

REST_FRAMEWORK = {
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
}

SPECTACULAR_SETTINGS = {
    'TITLE': 'Your API',
    'DESCRIPTION': 'API documentation',
    'VERSION': '1.0.0',
}
```

#### Success Criteria
✅ Swagger UI accessible
✅ OpenAPI 3.0 schema valid
✅ All endpoints documented
✅ Request/response schemas generated

---

### 7. Docker Configuration

#### Requirements
- [ ] Multi-stage Dockerfile exists
- [ ] `docker-compose.yml` for local development
- [ ] `.dockerignore` file configured
- [ ] Non-root user in production stage
- [ ] Health check configured
- [ ] Environment variables properly passed
- [ ] Static files collected during build

#### Dockerfile Structure (Multi-Stage)
```dockerfile
# Stage 1: Builder
FROM python:3.11-slim as builder
RUN apt-get update && apt-get install -y build-essential libpq-dev curl
COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# Stage 2: Runtime
FROM python:3.11-slim
RUN apt-get update && apt-get install -y libpq5
RUN groupadd -r django && useradd -r -g django django
WORKDIR /app
COPY --from=builder /app/.venv /app/.venv
COPY --chown=django:django . /app/
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    DJANGO_SETTINGS_MODULE=config.settings.prod
USER django
RUN python manage.py collectstatic --noinput
HEALTHCHECK --interval=30s --timeout=3s \
    CMD python -c "import requests; requests.get('http://localhost:8000/health/')"
EXPOSE 8000
CMD ["gunicorn", "--bind", "0.0.0.0:8000", "--workers", "4", "config.wsgi:application"]
```

#### Verification
```bash
docker build -t myapp:latest .                # Should build successfully
docker run -p 8000:8000 myapp:latest          # Should start
docker ps                                      # Should show running container
curl http://localhost:8000/health/            # Should return healthy
```

#### Success Criteria
✅ Image builds in <5 minutes
✅ Final image size <500MB
✅ Non-root user runs application
✅ Health check responds correctly
✅ All services start successfully

---

### 8. Pre-commit Hooks

#### Requirements
- [ ] `.pre-commit-config.yaml` configured
- [ ] Hooks installed via `pre-commit install`
- [ ] Ruff linting enabled
- [ ] Ruff formatting enabled
- [ ] Mypy type checking enabled
- [ ] Gitleaks secret scanning enabled

#### Configuration Example
```yaml
repos:
  - repo: https://github.com/astral-sh/ruff-pre-commit
    rev: v0.2.0
    hooks:
      - id: ruff
        args: [--fix]
      - id: ruff-format

  - repo: https://github.com/pre-commit/mirrors-mypy
    rev: v1.8.0
    hooks:
      - id: mypy
        additional_dependencies: [django-stubs]

  - repo: https://github.com/gitleaks/gitleaks
    rev: v8.18.1
    hooks:
      - id: gitleaks
```

#### Verification
```bash
pre-commit run --all-files               # Should run all hooks
git commit --allow-empty -m "test"       # Should trigger hooks
```

#### Success Criteria
✅ Hooks run on every commit
✅ All hooks pass in <10 seconds
✅ Developers can't commit failing code

---

### 9. Makefile Commands

#### Requirements
- [ ] `Makefile` exists in project root
- [ ] Common targets defined (install, dev, test, lint, format, check-all)
- [ ] `make check-all` runs all quality checks
- [ ] Help target documents all commands

#### Standard Makefile
```makefile
.DEFAULT_GOAL := help
PYTHON := uv run python
MANAGE := $(PYTHON) manage.py

.PHONY: install
install: ## Install dependencies
	uv sync --all-groups
	uv run pre-commit install

.PHONY: dev
dev: ## Run development server
	$(MANAGE) runserver

.PHONY: test
test: ## Run tests
	$(PYTHON) -m pytest

.PHONY: test-cov
test-cov: ## Run tests with coverage
	$(PYTHON) -m pytest --cov --cov-report=html

.PHONY: lint
lint: ## Lint code
	uv run ruff check .

.PHONY: format
format: ## Format code
	uv run ruff check --fix .
	uv run ruff format .

.PHONY: typecheck
typecheck: ## Type check
	uv run mypy .

.PHONY: security-scan
security-scan: ## Run security scans
	gitleaks detect --source . --verbose

.PHONY: check-all
check-all: format lint typecheck test security-scan ## Run ALL checks
	@echo "✅ All checks passed!"

.PHONY: help
help: ## Display help
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z_-]+:.*?##/ { printf "  %-20s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)
```

#### Verification
```bash
make help                        # Should show all commands
make install                     # Should install dependencies
make check-all                   # Should pass in <30 seconds
```

#### Success Criteria
✅ `make check-all` passes
✅ All checks complete in <30 seconds
✅ Help documentation complete

---

## Development Workflow Standards

### 1. Meeting Notes to Requirements

#### Requirements
- [ ] Access to client portal (https://client.benmore.tech)
- [ ] Gemini API key configured
- [ ] Meeting transcripts stored in portal
- [ ] Technical requirements extracted via AI
- [ ] Action plans documented

#### Workflow Steps
1. **Access Portal** → Retrieve meeting transcript
2. **Extract Requirements** → Use Gemini to identify technical requirements
3. **Generate Action Plan** → Use Claude Opus 4.5 in plan mode
4. **Execute Plan** → Use Claude Sonnet 4.5 with skills/superpowers

#### Prompt Template (Gemini)
```
Read this meeting transcript and extract the technical requirements
as a software developer. For each requirement, explain:
- What needs to be built/fixed
- The technical component involved
- Why it's important for the product

Be specific, technical, and actionable.

[PASTE TRANSCRIPT HERE]

SUMMARIZE KEY ACTION PLANS from a technical perspective, I gave you
bullet points, use subagents and build me a very detailed technical
plan with files to modify and bullet pointed lists along with key
snippets from the transcripts
```

#### Success Criteria
✅ All meetings transcribed within 24 hours
✅ Technical requirements extracted for all meetings
✅ Action plans created within 48 hours
✅ Plans include ASCII diagrams and API specs

---

### 2. Claude Code Ecosystem Setup

#### Requirements - MCP Servers
- [ ] Context7 configured for live documentation
- [ ] Hyperbrowser configured for web automation
- [ ] Agent Browser installed for local testing
- [ ] MCP servers in `~/.claude/settings.json`

#### Requirements - Plugins
- [ ] Superpowers marketplace added
- [ ] Official Anthropic marketplace added
- [ ] Superpowers plugin installed
- [ ] Code Review plugin installed
- [ ] Commit Commands plugin installed
- [ ] Double Shot Latte plugin installed

#### Requirements - Skills
- [ ] skills.sh accessible
- [ ] Superpowers skills available
- [ ] Custom `.claude/skills/` directory created if needed

#### Configuration (settings.json)
```json
{
  "mcpServers": {
    "context7": {
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp@latest", "--api-key", "ctx7sk_YOUR_KEY"]
    },
    "hyperbrowser": {
      "command": "npx",
      "args": ["-y", "hyperbrowser-mcp"],
      "env": {
        "HYPERBROWSER_API_KEY": "hb_YOUR_KEY"
      }
    }
  },
  "enabledPlugins": {
    "superpowers@superpowers-marketplace": true,
    "code-review@claude-plugins-official": true,
    "commit-commands@claude-plugins-official": true,
    "double-shot-latte@superpowers-marketplace": true
  },
  "env": {
    "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1"
  }
}
```

#### Verification
```bash
cat ~/.claude/settings.json | jq '.mcpServers'     # Should show MCP config
claude                                             # Should start with plugins
/plugin list                                       # Should show installed plugins
/superpowers:brainstorming                        # Should invoke skill
```

#### Success Criteria
✅ All MCP servers connected
✅ Plugins installed and enabled
✅ Skills accessible via slash commands
✅ Agent teams available

---

### 3. Git & Version Control Standards

#### Requirements
- [ ] Repository initialized with `git init`
- [ ] `.gitignore` properly configured
- [ ] Main branch protected (requires PR reviews)
- [ ] Branch naming convention followed
- [ ] Commits follow conventional commits format
- [ ] Pre-commit hooks installed

#### Branch Naming Convention
```
feature/short-description
bugfix/issue-description
hotfix/urgent-fix
refactor/component-name
docs/documentation-update
```

#### Commit Message Format
```
type(scope): short description

Longer explanation if needed

Co-Authored-By: Claude Sonnet 4.5 (1M context) <noreply@anthropic.com>
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`

#### Verification
```bash
git log --oneline -5                              # Should show clean history
git config --get branch.main.protected            # Should be true
git log -1 --pretty=%B | grep "Co-Authored-By"   # Should include co-author
```

#### Success Criteria
✅ Clean git history
✅ Meaningful commit messages
✅ Pre-commit hooks prevent bad commits
✅ Protected main branch

---

## Deployment Standards

### 1. Heroku Deployment

#### Requirements
- [ ] Heroku CLI installed and authenticated
- [ ] `Procfile` exists with web and release processes
- [ ] `runtime.txt` specifies Python version
- [ ] PostgreSQL add-on configured
- [ ] Redis add-on configured (if needed)
- [ ] Environment variables set via `heroku config`
- [ ] Static files collected via whitenoise

#### Procfile Template
```
web: gunicorn config.wsgi:application --bind 0.0.0.0:$PORT
release: python manage.py migrate
```

#### Verification
```bash
heroku ps                                # Should show running dynos
heroku logs --tail                       # Should show application logs
heroku run python manage.py check       # Should pass
curl https://your-app.herokuapp.com/health/  # Should return healthy
```

#### Success Criteria
✅ Application deploys successfully
✅ Migrations run automatically
✅ Zero-downtime deployments
✅ Health checks passing

---

### 2. DigitalOcean Deployment

#### Requirements
- [ ] Server access configured (SSH or web console)
- [ ] PM2 process manager installed
- [ ] Nginx reverse proxy configured
- [ ] PostgreSQL database created
- [ ] Python environment with `uv`
- [ ] Deployment script (`add-project.js`) configured
- [ ] Environment variables in `.env` file

#### Deployment Workflow
1. Connect to server via web console
2. Run deployment script: `node add-project.js`
3. Configure `.env` file with secrets
4. Run migrations: `uv run python manage.py migrate`
5. Start with PM2: `pm2 start ecosystem.config.js --only yourproject`
6. Verify: `pm2 status | grep yourproject`

#### Common Commands
```bash
cd /root/YOUR_REPOS/YOUR_PROJECT/backend
git pull origin main                     # Update code
uv sync                                  # Update dependencies
uv run python manage.py migrate          # Run migrations
pm2 restart yourproject                  # Restart application
pm2 logs yourproject --lines 50          # View logs
```

#### Verification
```bash
pm2 status | grep yourproject            # Should show online
curl http://your-domain.com/health/      # Should return healthy
sudo systemctl status nginx              # Should be active
```

#### Success Criteria
✅ Application accessible via domain
✅ PM2 shows process as online
✅ Nginx routing correctly
✅ Database connections working

---

## Code Review Standards

### 1. PR Review Process

#### Requirements - Initial Setup
- [ ] GitHub App installed (`/install-github-app`)
- [ ] Claude GitHub app installed for organization
- [ ] All developers added to GitHub organization
- [ ] Sentry integration configured

#### Requirements - Project Management
- [ ] GitHub Project created for roadmap
- [ ] Project assigned to repository
- [ ] Issues and milestones defined
- [ ] Timeline updated iteratively
- [ ] All tickets linked to project

#### PR Review Workflow
1. **Analyze with Claude** (Sonnet 4.5 Plan Mode)
   - Paste PR link
   - Include ticket/requirement details
   - Request hyper-critical review

2. **Review Intelligence**
   - Check for missing tickets
   - Verify acceptance criteria met
   - Identify deviations from spec

3. **Post Feedback**
   - Comment on PR via GitHub CLI
   - Request changes if needed
   - Verify "Files Changed" manually

4. **Final Checks**
   - GitHub Actions passing
   - Vercel deployment successful
   - Sentry checks green
   - Claude checks passed

#### Review Prompt Template
```bash
Look at the PR and the files in detail excluding the django-production
commit, look at the tickets in detail and see if we have achieved our
goals? [INSERT PR LINK]
  - [Paste Ticket/Requirement 1 details...]
  - [Paste Ticket/Requirement 2 details...]
  - [Paste Ticket/Requirement 3 details...]

Review the code, the file changes, break it down hyper-critically,
ensure we have achieved acceptance criteria and give me a summary
for all updates!
```

#### Verification Checklist
- [ ] AI analysis completed with Claude Sonnet 4.5
- [ ] "Files Changed" manually verified
- [ ] Comments posted on PR
- [ ] GitHub Actions passed
- [ ] Vercel deployment successful
- [ ] Sentry checks green
- [ ] Claude checks passed

#### Success Criteria
✅ All PRs reviewed within 24 hours
✅ AI-assisted analysis standard practice
✅ Acceptance criteria verified
✅ All automated checks passing

---

### 2. GitHub Projects Setup

#### Requirements
- [ ] Project board created with proper columns
- [ ] Issues template configured
- [ ] Milestones defined with dates
- [ ] Labels standardized across repos
- [ ] Automation rules configured

#### Project Columns Standard
1. **Backlog** - Not prioritized
2. **To Do** - Ready for development
3. **In Progress** - Currently being worked on
4. **In Review** - PR open, under review
5. **Done** - Merged to main

#### Issue Template Example
```markdown
## Description
[Clear description of the feature/bug]

## Acceptance Criteria
- [ ] Criteria 1
- [ ] Criteria 2
- [ ] Criteria 3

## Technical Notes
[Implementation details, API endpoints, database changes]

## Related Tickets
[Links to related issues]
```

#### Success Criteria
✅ All work tracked in GitHub Projects
✅ Issues linked to PRs
✅ Timeline reflects reality
✅ Team visibility into progress

---

## Developer Toolkit Requirements

### 1. Core Development Tools

#### Required Installations
- [ ] **ghostty** - GPU-accelerated terminal
- [ ] **tree** - Directory visualization
- [ ] **uv** - Python package manager
- [ ] **ripgrep (rg)** - Fast search tool
- [ ] **Rust** - Rust toolchain

#### macOS Installation
```bash
brew install ghostty tree uv ripgrep
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

#### Verification
```bash
ghostty --version
tree --version
uv --version
rg --version
rustc --version
```

---

### 2. System Utilities

#### Required Installations
- [ ] **Rectangle** - Window management (macOS)
- [ ] **Raycast** - Productivity launcher

#### Installation
```bash
brew install rectangle raycast
```

---

### 3. Version Control & Deployment

#### Required Installations
- [ ] **GitHub CLI (gh)** - GitHub command line
- [ ] **Vercel CLI** - Frontend deployment
- [ ] **Heroku CLI** - Backend deployment

#### Installation & Setup
```bash
brew install gh heroku
npm install -g vercel

gh auth login
heroku login
vercel login
```

#### Verification
```bash
gh --version
vercel --version
heroku --version
gh auth status
```

---

### 4. External Services

#### Required Services & APIs
- [ ] **Sentry** - Error tracking (https://sentry.io)
- [ ] **Cloudinary** - Media management (https://cloudinary.com)
- [ ] **Mailjet** - Email service (https://mailjet.com)
- [ ] **Gemini** - AI integration (https://ai.google.dev)

#### SDK Installation
```bash
# Python
pip install sentry-sdk mailjet-rest google-generativeai

# Node.js
npm install @sentry/node node-mailjet @google/generative-ai
```

---

## CI/CD & Automation Standards

### 1. GitHub Actions Workflows

#### Requirements - Backend (Django)
- [ ] `.github/workflows/backend.yml` exists
- [ ] Linting with ruff configured
- [ ] Format checking with ruff
- [ ] Type checking with mypy
- [ ] Tests with pytest and coverage
- [ ] PostgreSQL service for tests

#### Backend Workflow Template
```yaml
name: Backend CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  lint-format-test:
    runs-on: ubuntu-latest

    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_USER: postgres
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: test_db
        ports:
          - 5432:5432
        options: >-
          --health-cmd pg_isready
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5

    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - name: Install uv
        run: pip install uv
      - name: Install dependencies
        run: uv pip install -r requirements.txt --system
      - name: Lint
        run: ruff check .
      - name: Format check
        run: ruff format --check .
      - name: Type check
        run: mypy . --ignore-missing-imports
      - name: Test
        env:
          DATABASE_URL: postgres://postgres:postgres@localhost:5432/test_db
          DJANGO_SETTINGS_MODULE: config.settings.test
        run: pytest --tb=short -q
```

---

#### Requirements - Frontend (Next.js)
- [ ] `.github/workflows/frontend.yml` exists
- [ ] ESLint configured
- [ ] TypeScript type checking
- [ ] Prettier format checking
- [ ] Tests configured

#### Frontend Workflow Template
```yaml
name: Frontend CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  lint-format-test:
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: "npm"
          cache-dependency-path: frontend/package-lock.json
      - name: Install dependencies
        working-directory: frontend
        run: npm ci
      - name: Lint
        working-directory: frontend
        run: npm run lint
      - name: Type check
        working-directory: frontend
        run: npx tsc --noEmit
      - name: Format check
        working-directory: frontend
        run: npx prettier --check .
      - name: Test
        working-directory: frontend
        run: npm test -- --passWithNoTests
```

---

### 2. CI/CD Bot Integration

#### Required Bots
1. **Sentry Bot** - Runtime error tracking
2. **Vercel Bot** - Preview deployments
3. **GitHub Actions** - Automated checks
4. **Claude Bot** - AI-powered review

#### Sentry Bot Setup
- [ ] Sentry project created
- [ ] GitHub integration installed
- [ ] SDK installed (backend & frontend)
- [ ] `SENTRY_DSN` configured

#### Vercel Bot Setup
- [ ] Vercel GitHub app installed
- [ ] Project imported on Vercel
- [ ] Environment variables configured
- [ ] Preview deployments working

#### Claude Bot Setup
- [ ] Claude GitHub app installed
- [ ] `ANTHROPIC_API_KEY` repository secret added
- [ ] `.github/workflows/claude.yml` created
- [ ] `@claude` mentions trigger reviews

#### Claude Bot Workflow Template
```yaml
name: Claude Code

on:
  issue_comment:
    types: [created]
  pull_request_review_comment:
    types: [created]
  issues:
    types: [opened, assigned]
  pull_request_review:
    types: [submitted]

jobs:
  claude:
    if: |
      (github.event_name == 'issue_comment' && contains(github.event.comment.body, '@claude')) ||
      (github.event_name == 'pull_request_review_comment' && contains(github.event.comment.body, '@claude')) ||
      (github.event_name == 'pull_request_review' && contains(github.event.review.body, '@claude')) ||
      (github.event_name == 'issues' && (contains(github.event.issue.body, '@claude') || contains(github.event.issue.title, '@claude')))
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: write
      issues: write
      id-token: write
      actions: read
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 1
      - uses: anthropics/claude-code-action@v1
        with:
          anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
```

#### Success Criteria
✅ All 4 bots configured
✅ PRs show 4 checks before merge
✅ Preview deployments automatic
✅ Errors tracked in Sentry

---

## Security Standards

### 1. Secret Management

#### Requirements
- [ ] No secrets in code or version control
- [ ] `.env` file in `.gitignore`
- [ ] `.env.example` template provided
- [ ] Gitleaks configured and passing
- [ ] All secrets in environment variables
- [ ] Secure key generation process documented

#### Gitleaks Configuration (gitleaks.toml)
```toml
title = "Gitleaks Configuration"

[extend]
useDefault = true

[[rules]]
id = "django-secret-key"
description = "Django SECRET_KEY"
regex = '''SECRET_KEY\s*=\s*['\"]([^'\"]{20,})['\"]'''
tags = ["key", "django"]

[[rules]]
id = "aws-access-key"
description = "AWS Access Key"
regex = '''(A3T[A-Z0-9]|AKIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA|ASIA)[A-Z0-9]{16}'''
tags = ["key", "AWS"]

[allowlist]
paths = [
    '''\.env\.example$''',
    '''^tests/fixtures/.*''',
]

[[allowlist.regexes]]
regex = '''SECRET_KEY\s*=\s*['\"]django-insecure-.*['\"]'''
```

#### Verification
```bash
gitleaks detect --source . --verbose     # Should pass
grep -r "password\|secret\|key" --include="*.py" | grep -v "env\|ENV"  # Should be minimal
test -f .env.example                     # Should exist
grep "\.env$" .gitignore                 # Should be present
```

#### Success Criteria
✅ Gitleaks scan passes
✅ No hardcoded credentials
✅ Secret generation documented
✅ Team trained on secret management

---

### 2. Django Security Configuration

#### Production Security Checklist
- [ ] `DEBUG = False`
- [ ] `SECRET_KEY` from environment
- [ ] `ALLOWED_HOSTS` configured (no wildcard)
- [ ] `SECURE_SSL_REDIRECT = True`
- [ ] `SECURE_HSTS_SECONDS = 31536000`
- [ ] `SECURE_HSTS_INCLUDE_SUBDOMAINS = True`
- [ ] `SESSION_COOKIE_SECURE = True`
- [ ] `CSRF_COOKIE_SECURE = True`
- [ ] `SECURE_CONTENT_TYPE_NOSNIFF = True`
- [ ] `X_FRAME_OPTIONS = 'DENY'`
- [ ] `SECURE_BROWSER_XSS_FILTER = True`

#### Production Settings Template (prod.py)
```python
from .base import *
from .base import env
import sentry_sdk
from sentry_sdk.integrations.django import DjangoIntegration

DEBUG = False
ALLOWED_HOSTS = env.list("ALLOWED_HOSTS")

# Security
SECURE_SSL_REDIRECT = True
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = 'DENY'
SECURE_BROWSER_XSS_FILTER = True

# Sentry
sentry_sdk.init(
    dsn=env("SENTRY_DSN"),
    integrations=[DjangoIntegration()],
    traces_sample_rate=0.1,
    environment="production",
)
```

#### Verification
```bash
DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py check --deploy
```

#### Success Criteria
✅ Django deployment check passes
✅ All security headers configured
✅ HTTPS enforced
✅ No security warnings

---

## Testing Standards

### 1. Unit Testing

#### Requirements
- [ ] Pytest configured with Django plugin
- [ ] `conftest.py` with shared fixtures
- [ ] Model tests cover all models
- [ ] View tests cover all views
- [ ] API tests cover all endpoints
- [ ] Test coverage ≥80%

#### Test Categories
```python
# tests/test_models.py - Model tests
import pytest
from django.contrib.auth import get_user_model

User = get_user_model()

@pytest.mark.django_db
def test_user_creation():
    user = User.objects.create_user(
        email="test@example.com",
        password="testpass123"
    )
    assert user.email == "test@example.com"
    assert user.check_password("testpass123")

# tests/test_views.py - View tests
@pytest.mark.django_db
def test_homepage_view(client):
    response = client.get("/")
    assert response.status_code == 200

# tests/test_api.py - API tests
@pytest.mark.django_db
def test_api_list_endpoint(api_client, user):
    api_client.force_authenticate(user=user)
    response = api_client.get("/api/items/")
    assert response.status_code == 200
    assert "results" in response.json()
```

#### Success Criteria
✅ All tests pass
✅ Coverage ≥80%
✅ Tests run in <60 seconds
✅ No flaky tests

---

### 2. Integration Testing

#### Requirements
- [ ] End-to-end workflow tests
- [ ] Database transaction tests
- [ ] External service mocks
- [ ] Authentication flow tests

#### Example Integration Test
```python
import pytest
from rest_framework.test import APIClient

@pytest.mark.django_db
def test_complete_user_registration_flow():
    client = APIClient()

    # Register
    response = client.post("/api/auth/register/", {
        "email": "newuser@example.com",
        "password": "securepass123"
    })
    assert response.status_code == 201

    # Login
    response = client.post("/api/auth/login/", {
        "email": "newuser@example.com",
        "password": "securepass123"
    })
    assert response.status_code == 200
    token = response.json()["token"]

    # Access protected endpoint
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    response = client.get("/api/profile/")
    assert response.status_code == 200
```

---

## Documentation Standards

### 1. Code Documentation

#### Requirements
- [ ] Docstrings for all public functions/classes
- [ ] Type hints on function signatures
- [ ] README.md at project root
- [ ] API documentation generated (drf-spectacular)
- [ ] Architecture decisions documented

#### Docstring Format (Google Style)
```python
def create_user(email: str, password: str, **extra_fields) -> User:
    """
    Create a new user with the given email and password.

    Args:
        email: User's email address (must be unique)
        password: User's password (will be hashed)
        **extra_fields: Additional user fields

    Returns:
        User: The created user instance

    Raises:
        ValueError: If email is not provided
        ValidationError: If email format is invalid

    Example:
        >>> user = create_user("test@example.com", "securepass")
        >>> user.email
        'test@example.com'
    """
    if not email:
        raise ValueError("Email is required")
    return User.objects.create_user(email, password, **extra_fields)
```

---

### 2. Project Documentation

#### README.md Requirements
- [ ] Project description
- [ ] Setup instructions
- [ ] Environment variables documentation
- [ ] Development workflow
- [ ] Deployment instructions
- [ ] Contributing guidelines

#### README.md Template
```markdown
# Project Name

Brief description of the project.

## Setup

### Prerequisites
- Python 3.12+
- PostgreSQL 16+
- Redis 7+

### Installation
```bash
git clone https://github.com/org/repo.git
cd repo
uv sync --all-groups
cp .env.example .env
# Edit .env with your secrets
uv run python manage.py migrate
uv run python manage.py runserver
```

## Development

### Running Tests
```bash
make test
make test-cov
```

### Code Quality
```bash
make lint
make format
make typecheck
make check-all
```

## Deployment

See [deployment docs](docs/deployment.md)

## Contributing

1. Create feature branch
2. Make changes
3. Run `make check-all`
4. Submit PR
```

---

## Master Audit Checklist

Use this checklist to audit any Benmore project for compliance with standards.

### Project Setup
- [ ] Repository initialized with Git
- [ ] `.gitignore` properly configured
- [ ] `README.md` with complete documentation
- [ ] `LICENSE` file present (if open source)
- [ ] `.env.example` exists and documented

### Python/Django Configuration
- [ ] `uv` package manager used
- [ ] `pyproject.toml` configured
- [ ] `uv.lock` committed
- [ ] Django settings split (base/dev/prod/test)
- [ ] Environment variables via django-environ

### Code Quality
- [ ] `ruff` configured for linting
- [ ] `ruff` configured for formatting
- [ ] `mypy` configured for type checking
- [ ] `pre-commit` hooks installed
- [ ] `.pre-commit-config.yaml` exists
- [ ] `Makefile` with standard targets
- [ ] `make check-all` passes in <30 seconds

### Testing
- [ ] `pytest` configured with Django plugin
- [ ] `tests/` directory exists
- [ ] `conftest.py` with fixtures
- [ ] Test coverage ≥80%
- [ ] All tests passing
- [ ] Integration tests included

### Security
- [ ] No secrets in code
- [ ] `.env` in `.gitignore`
- [ ] `gitleaks.toml` configured
- [ ] Gitleaks scan passes
- [ ] Django deployment check passes
- [ ] Security headers configured (production)

### API Documentation (if DRF)
- [ ] `drf-spectacular` installed
- [ ] OpenAPI schema generated
- [ ] Swagger UI accessible
- [ ] All endpoints documented

### Docker
- [ ] Multi-stage Dockerfile exists
- [ ] `docker-compose.yml` for local dev
- [ ] `.dockerignore` configured
- [ ] Non-root user in production
- [ ] Health check configured
- [ ] Image builds successfully

### CI/CD
- [ ] GitHub Actions workflows exist
- [ ] Backend CI workflow (lint, format, typecheck, test)
- [ ] Frontend CI workflow (if applicable)
- [ ] All CI checks passing
- [ ] Sentry bot configured
- [ ] Vercel bot configured (if applicable)
- [ ] Claude bot configured

### Deployment
- [ ] Deployment platform chosen (Heroku/DigitalOcean)
- [ ] Deployment documentation exists
- [ ] Environment variables configured
- [ ] Database migrations automated
- [ ] Health check endpoint exists
- [ ] Monitoring configured (Sentry)

### Git Workflow
- [ ] Main branch protected
- [ ] PR reviews required
- [ ] Branch naming convention followed
- [ ] Commit message format followed
- [ ] Pre-commit hooks prevent bad commits

### Documentation
- [ ] README.md complete
- [ ] API documentation generated
- [ ] Setup instructions clear
- [ ] Environment variables documented
- [ ] Deployment guide exists
- [ ] Architecture decisions recorded

---

## Verification Commands

### Quick Health Check (Run First)
```bash
# Check if core tools are installed
uv --version && echo "✅ uv installed" || echo "❌ uv missing"
gitleaks version && echo "✅ gitleaks installed" || echo "❌ gitleaks missing"
docker --version && echo "✅ docker installed" || echo "❌ docker missing"
make --version && echo "✅ make installed" || echo "❌ make missing"
```

### Django Project Verification
```bash
# Verify project structure
test -f pyproject.toml && echo "✅ pyproject.toml exists" || echo "❌ Missing"
test -f uv.lock && echo "✅ uv.lock exists" || echo "❌ Missing"
test -f Makefile && echo "✅ Makefile exists" || echo "❌ Missing"
test -f .pre-commit-config.yaml && echo "✅ pre-commit config exists" || echo "❌ Missing"
test -f gitleaks.toml && echo "✅ gitleaks config exists" || echo "❌ Missing"
test -f Dockerfile && echo "✅ Dockerfile exists" || echo "❌ Missing"
test -f docker-compose.yml && echo "✅ docker-compose.yml exists" || echo "❌ Missing"

# Verify settings structure
test -d config/settings && echo "✅ Settings split exists" || echo "❌ Missing"
test -f config/settings/base.py && echo "✅ base.py exists" || echo "❌ Missing"
test -f config/settings/dev.py && echo "✅ dev.py exists" || echo "❌ Missing"
test -f config/settings/prod.py && echo "✅ prod.py exists" || echo "❌ Missing"
test -f config/settings/test.py && echo "✅ test.py exists" || echo "❌ Missing"
```

### Code Quality Verification
```bash
# Run all quality checks (should complete in <30 seconds)
make check-all

# Individual checks
uv run ruff check .                    # Linting
uv run ruff format --check .           # Format check
uv run mypy .                          # Type check
uv run pytest                          # Tests
gitleaks detect --source . --verbose   # Secret scan
```

### Security Verification
```bash
# Check for secrets
gitleaks detect --source . --verbose

# Django security check (development)
DJANGO_SETTINGS_MODULE=config.settings.dev python manage.py check

# Django security check (production)
DJANGO_SETTINGS_MODULE=config.settings.prod \
SECRET_KEY=test \
DATABASE_URL=postgresql://user:pass@localhost/db \
ALLOWED_HOSTS=example.com \
python manage.py check --deploy

# Verify .env in .gitignore
grep "^\.env$" .gitignore && echo "✅ .env ignored" || echo "❌ .env not ignored"

# Check for hardcoded secrets
grep -r "password\|secret\|key" --include="*.py" | grep -v "env\|ENV" | wc -l
```

### Testing Verification
```bash
# Run tests with coverage
uv run pytest --cov --cov-report=term-missing

# Check coverage percentage
uv run pytest --cov --cov-report=term | grep "TOTAL" | awk '{print $NF}'

# Parallel testing
uv run pytest -n auto

# Fast mode (fail fast, run last failed first)
uv run pytest -x --ff
```

### Docker Verification
```bash
# Build Docker image
docker build -t myapp:test . && echo "✅ Docker build successful" || echo "❌ Build failed"

# Start services
docker-compose up -d && echo "✅ Services started" || echo "❌ Start failed"

# Check service health
docker-compose ps

# Test health endpoint
sleep 5 && curl -f http://localhost:8000/health/ && echo "✅ Health check passed" || echo "❌ Health check failed"

# Stop services
docker-compose down
```

### CI/CD Verification
```bash
# Verify GitHub Actions workflows exist
test -f .github/workflows/backend.yml && echo "✅ Backend CI exists" || echo "❌ Missing"
test -f .github/workflows/frontend.yml && echo "✅ Frontend CI exists" || echo "❌ Missing"
test -f .github/workflows/claude.yml && echo "✅ Claude CI exists" || echo "❌ Missing"

# Check if workflows are valid (requires gh CLI)
gh workflow list
```

### Git Verification
```bash
# Check pre-commit hooks installed
pre-commit run --all-files && echo "✅ Pre-commit passes" || echo "❌ Pre-commit fails"

# Verify main branch protection (requires gh CLI)
gh api repos/{owner}/{repo}/branches/main/protection | jq '.required_pull_request_reviews'

# Check recent commit messages
git log --oneline -10
```

### Deployment Verification (Heroku)
```bash
# Check Heroku configuration
heroku config --app your-app-name

# Verify Procfile
test -f Procfile && echo "✅ Procfile exists" || echo "❌ Missing"

# Check runtime
test -f runtime.txt && echo "✅ runtime.txt exists" || echo "❌ Missing"

# Test deployment
heroku ps --app your-app-name
heroku logs --tail --app your-app-name
```

### Deployment Verification (DigitalOcean)
```bash
# Connect to server and verify
ssh root@your-server

# Check PM2 status
pm2 status

# Check specific project
pm2 status | grep yourproject

# View logs
pm2 logs yourproject --lines 50

# Check Nginx
sudo systemctl status nginx

# Check PostgreSQL
sudo systemctl status postgresql
```

### Complete Verification Script
Save as `verify-project.sh`:

```bash
#!/bin/bash

echo "🔍 Verifying Benmore Project Standards..."
echo ""

# Color codes
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Counter
PASS=0
FAIL=0

check() {
    if eval "$1" &>/dev/null; then
        echo -e "${GREEN}✅${NC} $2"
        ((PASS++))
    else
        echo -e "${RED}❌${NC} $2"
        ((FAIL++))
    fi
}

echo "📦 Core Tools"
check "uv --version" "uv installed"
check "gitleaks version" "gitleaks installed"
check "docker --version" "docker installed"
check "make --version" "make installed"
echo ""

echo "📁 Project Structure"
check "test -f pyproject.toml" "pyproject.toml exists"
check "test -f uv.lock" "uv.lock exists"
check "test -f Makefile" "Makefile exists"
check "test -f .pre-commit-config.yaml" "pre-commit config exists"
check "test -f Dockerfile" "Dockerfile exists"
check "test -d config/settings" "Settings split exists"
echo ""

echo "🔐 Security"
check "gitleaks detect --source . --verbose" "No secrets found"
check "grep '^\.env$' .gitignore" ".env in .gitignore"
check "test -f .env.example" ".env.example exists"
echo ""

echo "🧪 Testing"
check "uv run pytest --quiet" "Tests pass"
check "uv run pytest --cov --quiet" "Coverage generated"
echo ""

echo "🎨 Code Quality"
check "uv run ruff check ." "Ruff linting passes"
check "uv run ruff format --check ." "Ruff format passes"
check "uv run mypy ." "Mypy type check passes"
echo ""

echo "🐳 Docker"
check "docker build -t test:latest . --quiet" "Docker build succeeds"
echo ""

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Results: ${GREEN}${PASS} passed${NC}, ${RED}${FAIL} failed${NC}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [ $FAIL -eq 0 ]; then
    echo -e "${GREEN}🎉 All checks passed! Project meets Benmore standards.${NC}"
    exit 0
else
    echo -e "${RED}⚠️  Some checks failed. Please review and fix issues.${NC}"
    exit 1
fi
```

Run with: `bash verify-project.sh`

---

## Success Metrics

### Production Ready Criteria

A project is considered **production ready** when ALL of these are true:

#### Code Quality (Must Pass)
- ✅ `make check-all` passes in <30 seconds
- ✅ Pre-commit hooks run on every commit
- ✅ All pre-commit hooks pass
- ✅ Zero secrets in git (gitleaks passes)
- ✅ Type checking covers 90%+ of codebase

#### Testing (Must Pass)
- ✅ Tests pass with ≥80% coverage
- ✅ All tests run in <60 seconds
- ✅ No flaky tests
- ✅ Integration tests included

#### Security (Must Pass)
- ✅ Django deployment check passes (`--deploy` flag)
- ✅ All security headers configured
- ✅ HTTPS enforced in production
- ✅ Secrets properly managed

#### Infrastructure (Must Pass)
- ✅ Docker image builds successfully
- ✅ Docker services start and stay healthy
- ✅ Health check endpoint responds with 200 OK
- ✅ CI/CD pipeline passes on GitHub (all jobs green)

#### Documentation (Must Pass)
- ✅ README.md complete with setup instructions
- ✅ API documentation accessible (if using DRF)
- ✅ Environment variables documented in `.env.example`
- ✅ Deployment instructions exist

#### Monitoring (Must Pass)
- ✅ Sentry monitoring configured and capturing events
- ✅ Error tracking tested and working
- ✅ Performance monitoring enabled

### Performance Benchmarks

Target performance metrics for standard project:

- **Local validation:** <30 seconds for all checks
- **Test suite:** <60 seconds for full run
- **Docker build:** <5 minutes for multi-stage build
- **CI/CD pipeline:** <10 minutes for all jobs
- **Deployment:** <3 minutes from push to production
- **Code review:** <24 hours from PR creation

---

## Appendix

### Quick Reference Commands

#### Daily Development
```bash
make dev                    # Start development server
make test                   # Run tests
make test-cov              # Tests with coverage
make check-all             # Run all quality checks
```

#### Git Operations
```bash
git checkout -b feature/description
git add .
git commit -m "feat: description"
git push origin feature/description
gh pr create
```

#### Deployment
```bash
# Heroku
git push heroku main
heroku logs --tail

# DigitalOcean
ssh root@server
cd /root/project/backend
git pull origin main
uv sync
uv run python manage.py migrate
pm2 restart project
```

### Useful Links

- **Django Documentation:** https://docs.djangoproject.com/
- **uv Documentation:** https://github.com/astral-sh/uv
- **Ruff Documentation:** https://github.com/astral-sh/ruff
- **pytest Documentation:** https://docs.pytest.org/
- **drf-spectacular Documentation:** https://drf-spectacular.readthedocs.io/
- **Gitleaks Documentation:** https://github.com/gitleaks/gitleaks
- **Sentry Documentation:** https://docs.sentry.io/

### Contact & Support

- **Team Chat:** [Your team communication channel]
- **Code Reviews:** Tag @team-leads in PR comments
- **Issues:** Create GitHub issues with `help-wanted` label
- **Documentation Updates:** Submit PRs to dev-checklist repository

---

## Document Version History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | Feb 2026 | Benmore Team | Initial consolidated standards document |

---

**This is a living document. All team members are encouraged to propose improvements via PR.**
