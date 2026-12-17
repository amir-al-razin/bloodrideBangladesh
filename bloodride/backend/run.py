"""Start the API:  python run.py   (add --reload while developing).

On Windows, psycopg's async mode needs the selector event loop, not the default proactor loop,
so the server is started here instead of with the plain `uvicorn` command.
"""
import asyncio
import os
import sys

import uvicorn

HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", "8000"))

# How long a shutdown may wait for open connections before the process goes away. Uvicorn's default
# is "forever", and this app keeps Server-Sent Events streams open (the family tracking board, the
# rider's trip stream). A browser still watching one of those would make `--reload` wait forever:
# the reloader keeps the listening socket, no worker accepts, and every request hangs with no error
# in the log. Five seconds is enough for a normal request and short enough to never look like a hang.
GRACEFUL_SHUTDOWN_SECONDS = float(os.getenv("GRACEFUL_SHUTDOWN_SECONDS", "5"))

if __name__ == "__main__":
    if "--reload" in sys.argv:
        # the reloader runs the app in a subprocess that uvicorn starts with a selector loop
        uvicorn.run("app.main:app", host=HOST, port=PORT, reload=True, loop="asyncio",
                    timeout_graceful_shutdown=GRACEFUL_SHUTDOWN_SECONDS)
    else:
        server = uvicorn.Server(uvicorn.Config("app.main:app", host=HOST, port=PORT, loop="none",
                                               timeout_graceful_shutdown=GRACEFUL_SHUTDOWN_SECONDS))
        asyncio.run(server.serve(), loop_factory=asyncio.SelectorEventLoop)
