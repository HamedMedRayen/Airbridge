from contextlib import asynccontextmanager
from fastapi import FastAPI
from .routers import briefings, planning, routing, scenario
from .service import Service


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.service = Service()
    yield


app = FastAPI(title="AirBridge engine", lifespan=lifespan)
for module in (scenario, routing, planning, briefings):
    app.include_router(module.router)
