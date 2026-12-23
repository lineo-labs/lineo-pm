"""MCP server through which AI agents read and update the shared plan."""

from src.mcp_server.server import build_mcp_app, mcp

__all__ = ["build_mcp_app", "mcp"]
