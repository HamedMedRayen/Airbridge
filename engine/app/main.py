from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI
from . import config
from .ready import ready
from .routers import briefings, planning, routing, scenario
from .service import Service


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.service = None if config.SHARED_STORAGE else Service()
    yield


app = FastAPI(title="AirBridge engine", lifespan=lifespan)
for module in (scenario, routing, planning, briefings):
    app.include_router(module.router, dependencies=[Depends(ready)])
