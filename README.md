# HouseHeld - Family Chore Management App

A gamified family chore management platform with XP, badges, rewards, and allowance tracking.

## Project Structure

```
house-held/
├── backend/                # Django 5.x + DRF API
│   ├── config/            # Django project settings
│   │   ├── settings/
│   │   │   ├── base.py    # Shared settings
│   │   │   ├── dev.py     # Development
│   │   │   ├── prod.py    # Production
│   │   │   └── test.py    # Testing
│   │   ├── urls.py
│   │   ├── celery.py
│   │   ├── wsgi.py
│   │   └── asgi.py
│   ├── apps/              # Django applications
│   │   ├── users/         # Authentication, profiles
│   │   ├── chores/        # Chore management
│   │   ├── gamification/  # XP, badges, levels
│   │   ├── rewards/       # Reward shop
│   │   ├── notifications/ # Push notifications
│   │   └── subscriptions/ # Stripe payments
│   ├── pyproject.toml     # Dependencies + tool config
│   ├── Makefile           # Standard commands
│   └── manage.py
├── mobile/                 # React Native (Expo) app
│   └── src/
│       ├── app/           # Expo Router screens
│       ├── components/
│       ├── constants/     # Design tokens
│       ├── services/      # API client
│       └── config/
├── docs/                   # Project documentation
├── .github/workflows/     # CI/CD pipelines
└── .pre-commit-config.yaml
```

## Tech Stack

**Mobile:**
- React Native (Expo) with TypeScript
- Expo Router (file-based routing)
- JWT Authentication
- Firebase Cloud Messaging (push notifications)
- Cloudinary (photo uploads)

**Backend:**
- Django 5.x + Django REST Framework
- PostgreSQL 16
- Celery + Redis (scheduled tasks)
- Stripe (payments via separate website)
- Sentry (error tracking)
- uv (package management)
- Ruff (linting + formatting)
- MyPy (type checking)
- pytest (testing)

**Infrastructure:**
- DigitalOcean App Platform (hosting)
- DigitalOcean Managed PostgreSQL
- GitHub Actions (CI/CD)

## Getting Started

### Prerequisites
- Node.js 20+
- Python 3.12+
- PostgreSQL 16+
- Redis 7+
- uv (`curl -LsSf https://astral.sh/uv/install.sh | sh`)

### Backend Setup
```bash
cd backend
make install              # Install dependencies via uv
cp .env.example .env      # Configure environment
make migrate              # Run database migrations
make createsuperuser      # Create admin user
make dev                  # Start development server
```

### Mobile Setup
```bash
cd mobile
npm install
cp .env.example .env
npm start
```

## Development Workflow

1. **Create feature branch** from `develop`
   ```bash
   git checkout develop
   git pull
   git checkout -b feature/your-feature-name
   ```

2. **Make changes** and commit

3. **Run checks locally**
   ```bash
   # Backend (from backend/)
   make check-all          # Runs lint + format-check + type-check

   # Mobile (from mobile/)
   npm run lint
   npm run type-check
   npm test
   ```

4. **Push and create PR** to `develop`

## Backend Commands

Run `make help` from the `backend/` directory for the full list:

```bash
make dev              # Start development server
make test             # Run tests
make test-cov         # Run tests with coverage
make test-fast        # Run tests in parallel
make check-all        # Run all quality checks
make lint             # Ruff linting
make format           # Ruff formatting
make type-check       # MyPy type checking
make secrets-scan     # Gitleaks secret scanning
```

## Code Quality

**Automated checks run on every PR:**
- Linting (ESLint for mobile, Ruff for backend)
- Formatting (Prettier for mobile, Ruff for backend)
- Type checking (TypeScript for mobile, MyPy for backend)
- Test suites (Jest for mobile, pytest for backend)
- Secret scanning (Gitleaks)
- Pre-commit hooks (ruff, trailing whitespace, yaml/json validation)

## License

Proprietary - (c) 2026 HouseHeld / Benmore Studio
