# MVP4U - Most Valuable Product

Cross-platform grocery comparison and barcode scanning app with a FastAPI backend, SQLite/PostgreSQL database, and React Native (Expo) frontend for **Mobile** and **Web**.

---

## Prerequisites

- **Quick Start (No Docker):** [uv](https://docs.astral.sh/uv/) (Python) and [Bun](https://bun.sh/) (or Node.js v18+)
- **Full Container Setup (Optional):** [Docker](https://docs.docker.com/get-docker/) or [Podman](https://podman.io/)
- **Mobile Camera Scanning:** [Expo Go](https://expo.dev/go) on iOS / Android

---

## Option 1: Quick Start (No Docker — Local & Codespaces)

Use this **standalone** single-port setup for fast local web demos or GitHub Codespaces (uses local SQLite automatically, no Docker or second terminal needed):

```bash
# 1. Build the web UI (run once, or after frontend edits)
cd frontend && bun install && bunx expo export --platform web

# 2. Start FastAPI serving both the API and Web UI on port 8000
cd ../backend && uv run uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

Open `http://localhost:8000` (or the forwarded port `8000` URL in Codespaces).
- **Swagger Docs:** `http://localhost:8000/docs`
- **Backend Tests:** `cd backend && uv run pytest tests/ -v`

---

## Option 2: Full Setup (Two-Server Dev & Mobile Expo Go)

Use this **alternative** setup if you want PostgreSQL in Docker, hot-reloading UI development, or **live phone camera scanning** via Expo Go.

### 1. Start the Backend
Choose **one** of:
- **Docker / Podman (PostgreSQL):** `docker compose up --build` (or `podman compose up --build`)
- **Local without Docker (SQLite):** `cd backend && uv run uvicorn main:app --host 0.0.0.0 --port 8000 --reload`
- **Hosted Backend (No Python needed):** Set `EXPO_PUBLIC_API_URL=https://your-backend-url` in `frontend/.env` (see `frontend/.env.example`) and skip running the backend locally.

### 2. Start the Frontend
```bash
cd frontend && bun install
```
- **Mobile (Phone Camera via Expo Go):**
  ```bash
  bun run start
  ```
  Scan the QR code in **Expo Go** (or press `a`/`i` for Android/iOS emulator). Uses your phone's rear autofocus camera for barcode scanning.
- **Web (Hot-Reload Browser Dev):**
  ```bash
  bun run web
  ```
  Opens at `http://localhost:8081` (use manual barcode input on desktop browsers).

### 3. Run Backend Tests (Container)
```bash
docker compose exec backend pytest tests
# Or: podman exec mvp4u_backend_1 pytest tests
```

---

## Platform Notes

- **Firewall (Physical Phone Testing):** Allow inbound ports `8000` (API) and `8081` (Metro) on your local firewall.
- **Codespaces (Only if using Option 2 Web):** Set port `8000` **Port Visibility** to **Public** in the **Ports** tab so port `8081` can call it (not needed for Option 1).
