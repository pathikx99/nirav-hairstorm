# Nirav Hairstorm — Production Deployment Guide

This guide covers deployment options for the **Nirav Hairstorm** Universal Hair Colour Intelligence Platform.

---

## Architecture Overview

The system has two runtime services and no external database:
1. **Backend API**: Python 3.11+, FastAPI, Pydantic v2, and Uvicorn serving manufacturer catalogues directly in memory from `data/manufacturers/`.
2. **Frontend Application**: Next.js 16.4+, React 19, TypeScript, and Tailwind CSS.

---

## Option 1: Docker Compose (Recommended)

Ideal for VPS, DigitalOcean Droplets, AWS EC2, Hetzner, or local production environments.

### 1. Prerequisites
- Docker (version 24.0+)
- Docker Compose (v2.20+)
- Git

### 2. Clone Repository & Configure Environment
```bash
git clone <your-repo-url> nirav-hairstorm
cd nirav-hairstorm
```

The repository uses two environment files:
- `.env.local` — local development defaults (gitignored)
- `.env.prod` — production template (replace the placeholder domains before deploying)

Update `.env.prod`:
```ini
DEBUG=false
RATE_LIMIT_ENABLED=true
RATE_LIMIT_PER_MINUTE=300
TRUSTED_PROXY_IPS=["127.0.0.1","::1","10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"]
CORS_ORIGINS=["https://app.yourdomain.com"]
NEXT_PUBLIC_API_URL=https://api.yourdomain.com/api/v1
```

### 3. Build & Launch Containers
```bash
docker compose --env-file .env.prod up -d --build
```

*(For local Compose runs, pass `--env-file .env.local` or omit the flag to use defaults.)*

### 4. What Happens Automatically on Startup
- The backend loads all manufacturer shade catalogues, developers, and rules from `data/manufacturers/` into memory via `JsonCatalogueStore`.
- The Next.js frontend builds with `NEXT_PUBLIC_API_URL` and serves production assets on port `3000`.

### 5. Verify Running Containers
```bash
docker compose ps
```
Default container endpoints:
- **Web App:** `http://your-server-ip:3000`
- **Backend API:** `http://your-server-ip:8000/api/v1`
- **Health Check:** `http://your-server-ip:8000/health`
- **Interactive Swagger Docs:** `http://your-server-ip:8000/docs` *(disabled when `DEBUG=false`)*

---

## Setting Up Nginx Reverse Proxy with HTTPS (SSL)

To expose the application on ports 80/443 with your custom domain:

### 1. Install Nginx & Certbot on Host
```bash
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx
```

### 2. Nginx Configuration
Create `/etc/nginx/sites-available/hairstorm`:
```nginx
# Frontend (Web Application)
server {
    server_name app.yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}

# Backend API
server {
    server_name api.yourdomain.com;

    client_max_body_size 2M;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### 3. Enable Site & Generate Free SSL Certificate
```bash
sudo ln -s /etc/nginx/sites-available/hairstorm /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx

sudo certbot --nginx -d app.yourdomain.com -d api.yourdomain.com
```

---

## Option 2: Cloud Platform Deployment (Vercel + Render / Railway)

### A. Deploy Frontend on Vercel
1. Sign in to [Vercel](https://vercel.com) and click **Add New Project**.
2. Connect your GitHub repository.
3. Configure project settings:
   - **Root Directory:** `frontend`
   - **Framework Preset:** Next.js
   - **Build Command:** `npm run build`
   - **Output Directory:** `.next`
4. Set Environment Variable:
   - `NEXT_PUBLIC_API_URL` = `https://api.yourdomain.com/api/v1`
5. Click **Deploy**.

### B. Deploy Backend on Render or Railway
A ready-to-use `render.yaml` blueprint is included at the repository root (using `Dockerfile.backend` with health check `/health`).

For manual setup:
- **Root Directory:** `.`
- **Runtime:** Docker (`Dockerfile.backend`) or Python 3.11+
- **Start Command (if not using Docker):**
  ```bash
  uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT
  ```
- **Environment Variables:**
  - `CORS_ORIGINS` = `["https://your-frontend.vercel.app"]`
  - `DEBUG` = `false`
  - `RATE_LIMIT_ENABLED` = `true`
  - `RATE_LIMIT_PER_MINUTE` = `300`

---

## Environment Variables Reference

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `DEBUG` | Enables `/docs`, `/redoc`, and `/openapi.json` (keep `false` in prod) | `false` |
| `RATE_LIMIT_ENABLED` | Enables per-IP rate limiting middleware | `true` |
| `RATE_LIMIT_PER_MINUTE` | Max requests per minute per client IP | `300` |
| `TRUSTED_PROXY_IPS` | JSON list of proxy IPs/CIDRs trusted for `X-Forwarded-For` / `X-Real-IP` | `["127.0.0.1","::1","10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"]` |
| `CORS_ORIGINS` | JSON list of allowed frontend origins | `["https://app.yourdomain.com"]` |
| `PORT` | Backend Uvicorn bind port (set automatically by most hosts) | `8000` |
| `NEXT_PUBLIC_API_URL` | Public backend API URL accessible by the user's browser | `https://api.yourdomain.com/api/v1` |
