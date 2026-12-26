"""API router package that aggregates individual endpoint routers."""

from fastapi import APIRouter

from src.routers.activities import router as activities_router
from src.routers.agent_hooks import router as agent_hooks_router
from src.routers.brainstorms import router as brainstorms_router
from src.routers.knowledge import router as knowledge_router
from src.routers.projects import router as projects_router
from src.routers.tasks import router as tasks_router
from src.routers.threads import router as threads_router

api_router = APIRouter(prefix="/api")
api_router.include_router(tasks_router)
api_router.include_router(activities_router)
api_router.include_router(brainstorms_router)
api_router.include_router(threads_router)
api_router.include_router(knowledge_router)
api_router.include_router(projects_router)
api_router.include_router(agent_hooks_router)

__all__ = ["api_router"]
