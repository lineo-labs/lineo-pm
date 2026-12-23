"""Application configuration using Pydantic settings.

Defines the `Setup` settings container and instantiates `setup` used by
other modules to access configuration values.
"""

from pydantic_settings import BaseSettings


class Setup(BaseSettings):
    """Configuration settings for the application.

    Attributes:
        DATABASE_URL (str): Database connection URL.
        LINEO_TOKEN (str): Shared secret for /mcp and /api/agent-hooks; empty disables it.
        CORS_ORIGINS (str): Comma separated list of allowed UI origins.
        MCP_ALLOWED_HOSTS (str): Host headers accepted on /mcp ("*" disables the check).
    """

    DATABASE_URL: str = "postgresql+psycopg://lineo:lineo@localhost:5432/lineo"
    LINEO_TOKEN: str = ""
    CORS_ORIGINS: str = "http://localhost:5173"
    SQL_ECHO: bool = False
    MCP_ALLOWED_HOSTS: str = "127.0.0.1:*,localhost:*,[::1]:*,backend:*,host.docker.internal:*"


setup = Setup()
