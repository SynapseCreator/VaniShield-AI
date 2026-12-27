from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.exotel import router as exotel_router
from app.api.local_calls import router as local_calls_router
from app.api.routes import router
from app.config import settings

app = FastAPI(
    title=settings.APP_NAME,
    description=(
        "AI-powered voice authenticity and "
        "scam risk assessment system."
    ),
    version=settings.API_VERSION
)

# FRONTEND_URL accepts a comma-separated list so production and
# pull-request preview deployments can call the same backend.
allowed_origins = [
    origin.strip().rstrip("/")
    for origin in settings.FRONTEND_URL.split(",")
    if origin.strip()
]
allowed_origins.append("http://127.0.0.1:5173")

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router, prefix="/api/v1")
app.include_router(exotel_router, prefix="/api/v1")
app.include_router(local_calls_router, prefix="/api/v1")

@app.get("/")
async def root():
    return {
        "message": "Welcome to VaniShield AI Backend",
        "docs": "/docs",
        "health": "/api/v1/health"
    }
