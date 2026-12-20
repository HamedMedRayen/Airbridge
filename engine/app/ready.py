"""Gives every request a ready Service."""
import threading
from fastapi import Request
from .service import Service
from .shared import Shared

_lock = threading.Lock()


def ready(request: Request):
    """Online the service is built on the first request, because storage credentials only arrive with a request.
    It is also where a long-running copy moves on to the new day's weather."""
    state = request.app.state
    with _lock:
        if getattr(state, "service", None) is None:
            state.service = Service(shared=Shared())
        state.service.refresh_if_new_day()
