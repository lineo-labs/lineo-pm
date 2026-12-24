"""FastAPI application bootstrap for the Lineo backend.

Serves the REST API used by the UI (/api), the agent hooks endpoint
(/api/agent-hooks) and the MCP server used by AI agents (/mcp).
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.db.database import init_db
from src.mcp_server import build_mcp_app, mcp
from src.routers import api_router
from src.routers.onboarding import router as onboarding_router
from src.services.plan_service import PlanError
from src.setup import setup

mcp_app = build_mcp_app()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Migrate the database and run the MCP session manager."""
    init_db()
    async with mcp.session_manager.run():
        yield


app = FastAPI(title="Lineo Backend", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in setup.CORS_ORIGINS.split(",") if o.strip()],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(api_router)
app.include_router(onboarding_router)


@app.exception_handler(PlanError)
async def plan_error_handler(_request: Request, exc: PlanError):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})


@app.get("/health")
def health_check():
    """Return a simple health status."""
    return {"status": "ok"}


# Mounted last so /api and /health take precedence; serves /mcp.
app.mount("/", mcp_app)
