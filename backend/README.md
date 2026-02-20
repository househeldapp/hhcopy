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
make test          # Run all tests
make test-cov      # With coverage
make test-fast     # Parallel tests
```

## Code Quality

```bash
make check-all     # All quality checks
make lint          # Ruff linting
make format        # Ruff formatting
make type-check    # MyPy type checking
```

## Environment Variables

See `.env.example` for all required environment variables.

## API Documentation

When server is running:
- Swagger UI: http://localhost:8000/api/docs/
- OpenAPI Schema: http://localhost:8000/api/schema/
