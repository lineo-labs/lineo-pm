"""Shared-token protection for the agent-facing endpoints (/mcp, /api/agent-hooks).

Disabled when `LINEO_TOKEN` is empty, which is fine for a local service.
"""

import secrets

from fastapi import Header, HTTPException

from src.setup import setup


def token_ok(authorization: str | None, x_lineo_token: str | None) -> bool:
    if not setup.LINEO_TOKEN:
        return True
    supplied = x_lineo_token or ""
    if authorization and authorization.lower().startswith("bearer "):
        supplied = authorization[7:]
    return secrets.compare_digest(supplied, setup.LINEO_TOKEN)


def require_token(
    authorization: str | None = Header(default=None),
    x_lineo_token: str | None = Header(default=None),
) -> None:
    if not token_ok(authorization, x_lineo_token):
        raise HTTPException(status_code=401, detail="Invalid or missing Lineo token")
