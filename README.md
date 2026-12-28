# Aurelis Financial

**Clarity in Finance. Confidence in Every Decision.**

All-in-one animated financial management platform featuring a React 19 + Vite + TypeScript + Tailwind CSS v4 frontend, real-time WebSocket updates, interactive financial visualizations, Leaflet 1.9 Financial Network Map, Kanban Planning Workspace, and SQLite/PostgreSQL persistence.

## Running in AI Studio / Full-Stack Node Runtime (Port 3000)

The unified full-stack runtime (`server.ts`) serves the `/api/v1/*` REST endpoints, `/ws` WebSocket connection manager, SQLite database (`app.db`), and Vite React frontend on port `3000`:

```bash
npm install
npm run dev
```

Production build & start:

```bash
npm run build
npm start
```

### Demonstration Account
- **Email**: `alex.mercer@aurelisfinancial.com`
- **Password**: `AurelisDemo2026!`

## Running the Standalone Python 3.11 / FastAPI Backend

A modular Python 3.11 + FastAPI + SQLAlchemy 2.0 + PyJWT + Argon2 backend is included under `backend/`:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Configure `DATABASE_URL` in `backend/.env` for local SQLite (`sqlite:///./app.db`) or production PostgreSQL / Supabase (`postgresql+psycopg://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require`).
