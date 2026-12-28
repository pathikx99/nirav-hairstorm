# Nirav Hairstorm
## Universal Hair Colour Intelligence Platform

**Technical Specification — Version 1.0**  
**Initial Market:** India  
**Product Category:** Professional hair colour assessment and formulation intelligence  
**Architecture:** Manufacturer-independent colour intelligence with manufacturer-specific technical systems

---

## Architecture Overview

1. **UHCR (Universal Hair Colour Representation v1.0):** Standardised depth (1–10 ICC), tone taxonomies, CIELAB/CIELCh metrics, and CIEDE2000 distance.
2. **Manufacturer Data Schema:** Independent namespaces for each brand preserving original shade notation (e.g. 7/1, 7.1, 7A) without loss.
3. **Shade Mapping Engine:** Deterministic mapping to UHCR with evidence classification and candidate ranking.
4. **Formulation Engine:** Constraint-based, safety-first evaluation of process feasibility across hair regions (roots, mid-lengths, ends).

---

## Tech Stack

- **Backend:** Python 3.11+, FastAPI, Pydantic v2 (in-memory JSON catalogue — no database required)
- **Frontend:** Next.js + TypeScript
- **Colour Science:** CIELAB, CIELCh, CIEDE2000 (Sharma et al. 2005)

---

## Getting Started

### 1. Prerequisites
- **Python:** 3.11+ (virtual environment available in `.venv`)
- **Node.js:** 18+ (tested with v20+)

---

### 2. Run the Backend API

Activate the virtual environment:
```bash
source .venv/bin/activate
```

Start the FastAPI development server (automatically loads all brand catalogues from `data/manufacturers/`):
```bash
uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 8000
```

- **API Base URL:** `http://localhost:8000/api/v1`
- **Interactive Swagger Docs:** `http://localhost:8000/docs` *(when `DEBUG=true`)*
- **Health Check:** `http://localhost:8000/health`

---

### 3. Run the Frontend (Next.js)

In a new terminal window:
```bash
cd frontend
npm run dev
```

- **Web Application:** `http://localhost:3000`

---

### 4. Run the Test Suite

Run all backend unit, integration, and validation tests:
```bash
pytest
```
Run with coverage:
```bash
pytest --cov=backend
```

---

## Production Deployment

For production deployment instructions with Docker Compose, Vercel, or cloud platforms, refer to the [Production Deployment Guide](documentation/DEPLOYMENT.md).

Quick 1-command full-stack container launch:
```bash
docker compose up -d --build
```
