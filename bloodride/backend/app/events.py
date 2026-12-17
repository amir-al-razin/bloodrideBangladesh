"""Single PostgreSQL LISTEN live_board broadcaster for SSE fan-out.

Replaces one-DB-connection-per-SSE-client with one shared listener connection and bounded
per-subscriber asyncio.Queue instances (capped at MAX_CLIENTS).
"""
import asyncio
import json
import logging
import os
from collections import defaultdict
from collections.abc import Awaitable, Callable

import psycopg
from fastapi import HTTPException, Request
from fastapi.responses import StreamingResponse
from psycopg.rows import dict_row

from .config import DATABASE_URL

log = logging.getLogger("bloodride.events")


class LiveBoardBroadcaster:
    """Fan out `live_board` NOTIFY payloads across SSE clients using one DB listener."""

    def __init__(self, max_clients: int = 200, queue_size: int = 32) -> None:
        self.max_clients = max_clients
        self.queue_size = queue_size
        self._subscribers: dict[str, set[asyncio.Queue[str]]] = defaultdict(set)
        self._task: asyncio.Task | None = None

    @property
    def client_count(self) -> int:
        return sum(len(qs) for qs in self._subscribers.values())

    def ensure_running(self) -> None:
        if self._task is None or self._task.done():
            try:
                asyncio.get_running_loop()
            except RuntimeError:
                return
            self._task = asyncio.create_task(self._listen_loop())

    async def stop(self) -> None:
        if self._task is not None and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None

    def subscribe(self, request_id: str) -> asyncio.Queue[str]:
        if self.client_count >= self.max_clients:
            raise HTTPException(
                503,
                {"error": "too_many_streams", "message": "Live updates are at capacity; please retry shortly"},
            )
        self.ensure_running()
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=self.queue_size)
        self._subscribers[str(request_id)].add(q)
        return q

    def unsubscribe(self, request_id: str, q: asyncio.Queue[str]) -> None:
        key = str(request_id)
        qs = self._subscribers.get(key)
        if not qs:
            return
        qs.discard(q)
        if not qs:
            self._subscribers.pop(key, None)

    def publish(self, request_id: str) -> None:
        key = str(request_id)
        for q in list(self._subscribers.get(key, ())):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(key)
            except asyncio.QueueFull:
                pass

    async def _listen_loop(self) -> None:
        dsn = os.getenv("TEST_DATABASE_URL") or DATABASE_URL
        while True:
            listen = None
            try:
                listen = await psycopg.AsyncConnection.connect(
                    dsn, autocommit=True, row_factory=dict_row, connect_timeout=5,
                    # Same clock as the pool: a listener that inserts nothing still runs whatever
                    # default the database would use, and Dhaka is the only date that matters here.
                    options="-c statement_timeout=15000 -c timezone=Asia/Dhaka",
                )
                await listen.execute("LISTEN live_board")
                while True:
                    async for note in listen.notifies(timeout=5):
                        if note.payload:
                            self.publish(note.payload)
                    if not self._subscribers:
                        await asyncio.sleep(0.1)
            except asyncio.CancelledError:
                raise
            except Exception as exc:                      # noqa: BLE001 - reconnect on transient DB errors
                log.warning("live_board listener reconnecting: %s", exc)
                await asyncio.sleep(1.0)
            finally:
                if listen is not None:
                    try:
                        await listen.close()
                    except Exception:                       # noqa: BLE001
                        pass


broadcaster = LiveBoardBroadcaster()


def sse_stream(
    request: Request,
    request_id: str,
    initial_payload: dict,
    load_next: Callable[[], Awaitable[tuple[dict | None, bool]]],
) -> StreamingResponse:
    """Shared SSE StreamingResponse using the single LiveBoardBroadcaster."""
    q = broadcaster.subscribe(str(request_id))

    async def stream():
        try:
            yield f"data: {json.dumps(initial_payload, default=str)}\n\n"
            while not await request.is_disconnected():
                try:
                    await asyncio.wait_for(q.get(), timeout=15.0)
                    while not q.empty():
                        q.get_nowait()
                    payload, should_stop = await load_next()
                    if payload is not None:
                        yield f"data: {json.dumps(payload, default=str)}\n\n"
                    if should_stop:
                        break
                except asyncio.TimeoutError:
                    yield ": heartbeat\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            broadcaster.unsubscribe(str(request_id), q)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        # no-transform: proxies (Next.js gzip) must not compress, or they hold the stream back
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
