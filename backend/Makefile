# HouseHeld Backend Makefile
# Benmore standard commands

.PHONY: help css install dev test test-cov check-all lint format type-check clean migrate migrations shell createsuperuser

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
	uv sync --extra dev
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

check-all: ## Run all quality checks (lint + format + type + test + secrets)
	@echo "$(GREEN)Running all quality checks...$(NC)"
	@echo ""
	@echo "$(YELLOW)1/5 Linting...$(NC)"
	@uv run ruff check .
	@echo "$(GREEN)✓ Linting passed$(NC)"
	@echo ""
	@echo "$(YELLOW)2/5 Formatting...$(NC)"
	@uv run ruff format --check .
	@echo "$(GREEN)✓ Format check passed$(NC)"
	@echo ""
	@echo "$(YELLOW)3/5 Type checking...$(NC)"
	@uv run mypy .
	@echo "$(GREEN)✓ Type checking passed$(NC)"
	@echo ""
	@echo "$(YELLOW)4/5 Tests...$(NC)"
	@uv run pytest --quiet
	@echo "$(GREEN)✓ Tests passed$(NC)"
	@echo ""
	@echo "$(YELLOW)5/5 Secret scanning...$(NC)"
	@gitleaks detect --source . --verbose
	@echo "$(GREEN)✓ Secret scan passed$(NC)"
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

css: ## Compile the landing site's Tailwind CSS (static/landing/site.css)
	cd tailwind && npm ci --no-audit --no-fund && npm run build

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
