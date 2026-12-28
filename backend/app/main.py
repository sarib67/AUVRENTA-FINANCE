from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.api.auth import router as auth_router
from app.core.config import get_settings
from app.core.security import decode_token
from app.db.base import Base
from app.db.session import engine
from app.models.account import Account  # noqa: F401
from app.models.domain import (  # noqa: F401
    AiConversation,
    AiMessage,
    Automation,
    Budget,
    Client,
    Investment,
    Notification,
    Payment,
    SupportTicket,
    WorkspaceTask,
)
from app.models.transaction import Transaction  # noqa: F401
from app.models.user import AuthSession, User, Workspace  # noqa: F401
from app.services.redis_otp import redis_otp_service
from app.websockets.manager import ws_manager

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield
    await redis_otp_service.close()


app = FastAPI(title="Auvrenta API", version="1.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_URL, "http://localhost:3000", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)

app.include_router(auth_router, prefix="/api")
app.include_router(auth_router, prefix="/api/v1")


@app.get("/api/v1/health")
@app.get("/api/health")
def health():
    return {"status": "ok", "service": "auvrenta-fastapi"}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = ""):
    payload = decode_token(token)
    if not payload or payload.get("type") != "access":
        await websocket.close(code=4001)
        return
    user_id = int(payload["sub"])
    await ws_manager.connect(user_id, websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(user_id, websocket)
