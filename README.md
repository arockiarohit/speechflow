# 🎙️ SpeechFlow – Real-Time Speech-to-Text

<p align="center">
  <strong>A production-quality, multilingual real-time speech-to-text web application</strong>
</p>

<p align="center">
  Built with React • FastAPI • Faster-Whisper • PostgreSQL • Docker
</p>

---

## ✨ Features

- **Real-Time Transcription** – Speak and see text appear progressively as you talk
- **Multilingual Support** – English, Hindi, and mixed Hindi-English speech
- **Automatic Language Detection** – Identifies the spoken language automatically
- **Full CRUD Operations** – Save, view, search, edit, and delete transcriptions
- **Professional Dashboard** – Real database-driven statistics and analytics
- **Audio Visualization** – Live audio level meter during recording
- **Dark Mode** – Light and dark theme support
- **Responsive Design** – Works on desktop and mobile
- **Docker Ready** – One-command deployment with Docker Compose
- **100% Open Source** – No paid APIs required

## 🏗️ Architecture

```
┌─────────────┐     WebSocket      ┌──────────────┐     SQL      ┌────────────┐
│   React UI  │ ◄──────────────► │  FastAPI     │ ◄──────────► │ PostgreSQL │
│   (Vite)    │     REST API       │  Backend     │              │  Database  │
│             │ ◄──────────────► │              │              │            │
└─────────────┘                    │  Faster-     │              └────────────┘
       │                           │  Whisper     │
       │                           │  AI Engine   │
  Browser Mic                      └──────────────┘
  (Web Audio API)
```

### How Real-Time Transcription Works

1. Browser captures live microphone audio using the Web Audio API (`AudioWorkletNode` with `ScriptProcessorNode` fallback)
2. Audio is downsampled to 16 kHz mono PCM16 and streamed in 500 ms binary frames over WebSocket
3. Backend validates and decodes incoming PCM16, WAV, or WebM/Ogg audio (via PyAV or `ffmpeg`)
4. `AudioBuffer` maintains a sliding window with configurable chunk (`3.0s`) and overlap (`0.5s`) durations
5. Faster-Whisper runs non-blocking inference (`asyncio.to_thread`) with Silero VAD silence filtering
6. Token-normalized overlap deduplication removes repeated boundary words across adjacent chunks
7. Interim partial text (`~0.8s`) and finalized text are streamed separately to the frontend
8. Client displays finalized text separately from live italic interim text, tracks detected language (including mixed Hindi-English), and supports pausing, resuming, editing, and saving to PostgreSQL

## 🛠️ Technology Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons |
| Backend | Python 3.11+, FastAPI, Uvicorn, Pydantic, SQLAlchemy |
| AI Engine | Faster-Whisper (CTranslate2-based Whisper) |
| Database | PostgreSQL 16 |
| Migrations | Alembic |
| Deployment | Docker, Docker Compose, Nginx |

## 📁 Project Structure

```
speech-to-text/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app entry point
│   │   ├── config.py            # Environment configuration
│   │   ├── database.py          # SQLAlchemy engine & sessions
│   │   ├── models/
│   │   │   └── transcription.py # SQLAlchemy ORM model
│   │   ├── schemas/
│   │   │   └── transcription.py # Pydantic validation schemas
│   │   ├── routers/
│   │   │   ├── transcriptions.py # CRUD REST endpoints
│   │   │   └── dashboard.py     # Dashboard stats & health
│   │   ├── services/
│   │   │   ├── gemini_service.py        # Optional Gemini transcription + hedging
│   │   │   ├── transcription_service.py # DB operations
│   │   │   └── whisper_service.py       # Faster-Whisper AI & provider router
│   │   ├── websocket/
│   │   │   └── handler.py       # WebSocket audio pipeline
│   │   └── utils/
│   │       ├── audio.py         # AudioBuffer & overlap deduplication
│   │       ├── audio_codecs.py  # WAV/PCM/PyAV/ffmpeg codecs & silence trim
│   │       ├── language.py      # Script & mixed-language detection
│   │       └── logging_config.py
│   ├── tests/
│   │   └── test_app.py          # Pytest test suite
│   ├── alembic/                 # Database migrations
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Layout.tsx       # Sidebar navigation
│   │   │   ├── AudioLevel.tsx   # Audio visualizer
│   │   │   └── ConfirmDialog.tsx
│   │   ├── pages/
│   │   │   ├── DashboardPage.tsx
│   │   │   ├── TranscriptionPage.tsx
│   │   │   ├── HistoryPage.tsx
│   │   │   └── SettingsPage.tsx
│   │   ├── services/
│   │   │   └── api.ts           # REST API client
│   │   ├── hooks/
│   │   │   ├── useTranscription.ts # WebSocket + Web Audio PCM16 capture
│   │   │   └── useDarkMode.ts
│   │   ├── utils/
│   │   │   ├── format.ts        # Shared duration/date/timer formatting
│   │   │   └── language.ts      # Language badge formatting
│   │   ├── types/
│   │   │   └── index.ts
│   │   ├── styles/
│   │   │   └── index.css        # Tailwind + custom CSS
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── package.json
│   ├── Dockerfile
│   └── .env.example
├── docker-compose.yml
├── .gitignore
└── README.md
```

## 🚀 Getting Started

### Prerequisites

- **Python 3.11+**
- **Node.js 18+** and npm
- **PostgreSQL 14+**
- **ffmpeg** (for WebM/Opus audio decoding)

### 1. Clone the Repository

```powershell
git clone https://github.com/YOUR_USERNAME/speechflow.git
cd speechflow
```

### 2. PostgreSQL Setup

```powershell
# Create the database
psql -U postgres -c "CREATE DATABASE speechflow;"
```

Or if using pgAdmin, create a database named `speechflow`.

### 3. Backend Setup

```powershell
cd backend

# Create virtual environment
python -m venv venv
.\venv\Scripts\Activate.ps1

# Install dependencies
pip install -r requirements.txt

# Configure environment
Copy-Item .env.example .env
# Edit .env to set DATABASE_URL, DATABASE_URL_SYNC, SECRET_KEY, and ALLOWED_ORIGINS

# Run database migrations
alembic upgrade head

# Start the backend server
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

The API will be available at `http://localhost:8000` and docs at `http://localhost:8000/docs`.

### 4. Frontend Setup

Open a new terminal:

```powershell
cd frontend

# Install dependencies
npm install

# Start the development server
npm run dev
```

The app will be available at `http://localhost:5173`.

### 5. Environment Variables

#### Backend (`backend/.env`)

`backend/.env.example` ships with empty secrets and database credentials. Copy it to `backend/.env` and populate the required values:

| Variable | Description | Example / Default |
|----------|-------------|-------------------|
| `DATABASE_URL` | PostgreSQL async connection string (required) | `postgresql+asyncpg://postgres:YOUR_PASSWORD@localhost:5432/speechflow` |
| `DATABASE_URL_SYNC` | PostgreSQL sync connection string for Alembic | `postgresql://postgres:YOUR_PASSWORD@localhost:5432/speechflow` |
| `SECRET_KEY` | Application secret key | _(set a random secret string)_ |
| `ALLOWED_ORIGINS` | CORS allowed origins (comma-separated) | `http://localhost:5173,http://localhost:3000` |
| `MODEL_SIZE` | Whisper model size: `tiny`, `base`, `small`, `medium` | `small` |
| `DEVICE` | Processing device: `cpu` or `cuda` | `cpu` |
| `COMPUTE_TYPE` | Computation precision: `int8`, `float16`, `float32` | `int8` |
| `LANGUAGE` | Force language (`en`, `hi`, `mixed`) or `auto` | `auto` |
| `CHUNK_DURATION_S` | Audio chunk duration in seconds | `3.0` |
| `OVERLAP_DURATION_S` | Overlap between chunks in seconds | `0.5` |
| `PARTIAL_INTERVAL_S` | Interim partial transcription interval in seconds | `0.8` |
| `GEMINI_API_KEY` | (Optional) Google Gemini API key for higher-accuracy multimodal transcription (falls back to Faster-Whisper if empty) | _(empty)_ |
| `GEMINI_MODEL` | (Optional) Gemini model ID used when `GEMINI_API_KEY` is set | `gemini-3.5-flash` |
| `TRANSCRIPTION_PROVIDER` | Provider mode: `auto` (Gemini if key set, else Faster-Whisper), `faster-whisper`, or `gemini` | `auto` |
| `HUGGINGFACE_TOKEN` | (Optional) HuggingFace token | _(empty)_ |

#### Frontend (`frontend/.env`)

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_API_BASE_URL` | Backend API base URL | _(empty – uses Vite proxy)_ |
| `VITE_WS_URL` | WebSocket URL | _(empty – auto-detected)_ |

## 🐳 Docker Deployment

### Quick Start

```powershell
# Build and start all services
docker compose up --build -d

# View logs
docker compose logs -f

# Stop services
docker compose down
```

The application will be available at `http://localhost` (port 80).

### Services

| Service | Port | Description |
|---------|------|-------------|
| `frontend` | 80 | Nginx serving React SPA + reverse proxy |
| `backend` | 8000 | FastAPI with Faster-Whisper |
| `db` | 5432 | PostgreSQL database |

### Docker Environment Variables

Create a `.env` file in the project root:

```env
SECRET_KEY=your-secure-secret-key
MODEL_SIZE=small
DEVICE=cpu
COMPUTE_TYPE=int8
```

## 📡 API Documentation

### REST Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/transcriptions` | Create a new transcription |
| `GET` | `/api/transcriptions` | List transcriptions (paginated, filterable) |
| `GET` | `/api/transcriptions/{id}` | Get a specific transcription |
| `PUT` | `/api/transcriptions/{id}` | Update a transcription |
| `DELETE` | `/api/transcriptions/{id}` | Delete a transcription |
| `GET` | `/api/dashboard/stats` | Get dashboard statistics |
| `GET` | `/health` | Health check with model/DB status |

### Query Parameters for `GET /api/transcriptions`

| Parameter | Type | Description |
|-----------|------|-------------|
| `page` | int | Page number (default: 1) |
| `page_size` | int | Items per page (default: 20, max: 100) |
| `search` | string | Search in transcription text |
| `language` | string | Filter by language |
| `date_from` | string | Filter from date (ISO format) |
| `date_to` | string | Filter to date (ISO format) |
| `sort_order` | string | `newest` or `oldest` |

### WebSocket Protocol

**Endpoint:** `ws://localhost:8000/ws/transcribe`

#### Client → Server Messages

Binary frames: raw 16 kHz mono PCM16 little-endian audio bytes, or JSON control messages:

```json
{"type": "start", "language": "auto"}
{"type": "pause"}
{"type": "resume"}
{"type": "stop"}
{"type": "audio", "audio": "<base64-encoded-audio>"}
{"type": "ping"}
```

#### Server → Client Messages

```json
{"type": "status", "status": "connected|recording|paused|stopped", "message": "..."}
{"type": "transcription", "text": "new text", "full_text": "complete transcript", "is_partial": false, "language": "en"}
{"type": "final_transcript", "text": "complete text", "language": "en", "duration": 15.5}
{"type": "error", "message": "error description"}
{"type": "pong"}
```

## 🤖 Model Configuration

### Available Models

| Model | Size | RAM Required | Quality | Speed |
|-------|------|-------------|---------|-------|
| `tiny` | ~75 MB | ~1 GB | Basic | Fastest |
| `base` | ~150 MB | ~1.5 GB | Good | Fast |
| `small` | ~500 MB | ~2.5 GB | Very Good | Medium |
| `medium` | ~1.5 GB | ~5 GB | Excellent | Slow |

### Changing the Model

Set the `MODEL_SIZE` environment variable:

```powershell
# In backend/.env
MODEL_SIZE=base  # For faster processing with less RAM
```

The model downloads automatically on first use from Hugging Face (no authentication required for public models).

## 🧪 Testing

### Backend Tests

```powershell
cd backend
.\venv\Scripts\Activate.ps1
pytest tests/ -v
```

### Frontend Tests & Build Check

```powershell
cd frontend
npm test
npm run build
```

### Test Coverage

The test suite covers:
- Audio buffer windowing, partial/finalized tracking, and punctuation-aware overlap deduplication
- Whisper service utilities (PCM16/WAV decoding, silence detection, mixed Hindi-English detection)
- Pydantic schema validation
- Full FastAPI CRUD lifecycle, filtering, sorting, pagination, and dashboard stats
- WebSocket streaming lifecycle, pause/resume/stop, duplicate prevention, and invalid audio rejection
- Frontend React component tests (Vitest + React Testing Library) for recording controls, mic permission errors, history CRUD, dashboard, and settings

## 🐙 GitHub Publishing

```powershell
# Initialize Git repository (if not already initialized)
git init

# Verify .env files are ignored and no secrets are staged
git status

# Stage and commit all project files
git add .
git commit -m "feat: implement SpeechFlow real-time multilingual speech-to-text app"

# Add your GitHub remote and push
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/speechflow.git
git push -u origin main
```

## ☁️ Cloud Deployment

### Requirements

- **HTTPS required** for microphone access in browsers
- **Sufficient RAM**: At least 2 GB for `small` model, 1 GB for `tiny`
- **ffmpeg** installed on the server for WebM audio decoding

### Recommended Platforms

| Platform | Notes |
|----------|-------|
| **AWS EC2** | t3.medium or larger; use Docker Compose |
| **Google Cloud Run** | Set min instances to 1; needs 2+ GB RAM |
| **Azure Container Apps** | Good Docker Compose support |
| **DigitalOcean Droplet** | 2+ GB RAM droplet with Docker |
| **Railway** | Docker-based; supports PostgreSQL addon |

### Deployment Steps

1. **Provision a server** with 2+ GB RAM and Docker installed
2. **Clone the repository** to the server
3. **Configure environment variables** (especially `SECRET_KEY`, `DATABASE_URL`)
4. **Set up HTTPS** using a reverse proxy (Nginx/Caddy) with Let's Encrypt
5. **Update CORS origins** in `ALLOWED_ORIGINS` to include your domain
6. **Update frontend URLs**: Set `VITE_API_BASE_URL` and `VITE_WS_URL` for production
7. **Build and start**: `docker-compose up --build -d`

### HTTPS / WSS Configuration

Browsers require HTTPS for microphone access on deployed sites. Use Caddy or Nginx with Let's Encrypt:

```
# Example Caddy config
yourdomain.com {
    reverse_proxy frontend:80
}
```

WebSocket connections automatically upgrade to WSS when using HTTPS.

## 🔧 Troubleshooting

### Microphone Not Working
- Ensure the site uses HTTPS (required for `getUserMedia`)
- Check browser permissions for microphone access
- Try a different browser (Chrome recommended)

### Model Loading Fails
- Ensure sufficient RAM (2.5 GB for `small` model)
- Try a smaller model: set `MODEL_SIZE=tiny`
- Check internet connection (model downloads on first use)

### WebSocket Connection Failed
- Verify the backend is running on port 8000
- Check CORS settings include the frontend origin
- In Docker, ensure `frontend` can reach `backend` by service name

### Database Connection Failed
- Verify PostgreSQL is running
- Check `DATABASE_URL` in `.env`
- Ensure the `speechflow` database exists

### Audio Not Transcribing
- Install `ffmpeg` for WebM/Opus audio decoding
- Check backend logs for errors: `docker-compose logs backend`
- Try speaking louder or reducing background noise

## 📄 License

This project is built for the **Procucev AI Tech Hiring Assignment**.

## 🙏 Acknowledgments

- [Faster-Whisper](https://github.com/SYSTRAN/faster-whisper) – Fast Whisper inference with CTranslate2
- [FastAPI](https://fastapi.tiangolo.com/) – Modern Python web framework
- [React](https://react.dev/) – UI library
- [Tailwind CSS](https://tailwindcss.com/) – Utility-first CSS framework
