# HouseHeld - Family Chore Management App

A gamified family chore management platform with XP, badges, rewards, and allowance tracking.

## 📱 Project Structure

- `mobile/` - React Native (Expo) mobile app for iOS + Android
- `backend/` - Django 5.x + DRF API + Payment Website
- `docs/` - Project documentation

## 🛠 Tech Stack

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

**Infrastructure:**
- DigitalOcean App Platform (hosting)
- DigitalOcean Managed PostgreSQL
- GitHub Actions (CI/CD)

## 🚀 Getting Started

### Prerequisites
- Node.js 20+
- Python 3.12+
- PostgreSQL 16+
- Redis 7+

### Backend Setup
```bash
cd backend
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env with your configuration
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver
```

### Mobile Setup
```bash
cd mobile
npm install
cp .env.example .env
# Edit .env with your configuration
npm start
```

## 📦 Development Workflow

1. **Create feature branch** from `develop`
   ```bash
   git checkout develop
   git pull
   git checkout -b feature/your-feature-name
   ```

2. **Make changes** and commit
   ```bash
   git add .
   git commit -m "feat: your feature description"
   ```

3. **Run checks locally**
   ```bash
   # Mobile
   cd mobile
   npm run lint
   npm run type-check
   npm test

   # Backend
   cd backend
   ruff check .
   black --check .
   pytest
   ```

4. **Push and create PR** to `develop`

5. **Wait for CI checks** to pass

6. **Get code review** approval

7. **Merge to develop**

## 🧪 Testing

### Mobile
```bash
cd mobile
npm test                  # Run all tests
npm test -- --watch       # Watch mode
npm test -- --coverage    # With coverage
```

### Backend
```bash
cd backend
pytest                              # Run all tests
pytest --cov                        # With coverage
pytest apps/chores/tests/           # Specific app
```

## 🔧 Code Quality

**Automated checks run on every PR:**
- ✅ Linting (ESLint for frontend, Ruff for backend)
- ✅ Formatting (Prettier for frontend, Black for backend)
- ✅ Type checking (TypeScript)
- ✅ Test suites (Jest for frontend, pytest for backend)

## 📚 Documentation

- [Technical Architecture](./docs/ARCHITECTURE.md)
- [API Documentation](./docs/API.md)
- [Deployment Guide](./docs/DEPLOYMENT.md)

## 📄 License

Proprietary - © 2026 HouseHeld / Benmore Studio

---

**Current Phase:** Phase 0 - Project Setup & Design Kit (Weeks 1-2)
