from fastapi import APIRouter, HTTPException, Request
from typing import Literal
from pydantic import BaseModel, Field

router = APIRouter(prefix="/plans", tags=["planning"])


class PlanRequest(BaseModel):
    events: list[str] = []
    now_hours: float = Field(0, ge=0, le=40)
    risk: Literal["off", "balanced", "cautious"] = "off"
    depart_country: str = ""
    arrive_country: str = ""


def _guard(fn):
    try:
        return fn()
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except RuntimeError as exc:
        raise HTTPException(500, str(exc))


@router.post("")
def create(body: PlanRequest, request: Request):
    return _guard(lambda: request.app.state.service.plan(
        body.events, body.now_hours, body.risk, body.depart_country, body.arrive_country))


@router.post("/price")
def price(body: PlanRequest, request: Request):
    return _guard(lambda: request.app.state.service.price(
        body.events, body.now_hours, body.risk, body.depart_country, body.arrive_country))


@router.get("/risk-cost")
def risk_cost(request: Request):
    return _guard(lambda: request.app.state.service.risk_cost())


@router.get("")
def history(request: Request):
    return request.app.state.service.store.history()


@router.get("/{plan_id}/versus-rule")
def versus_rule(plan_id: str, request: Request):
    s = request.app.state.service
    plan = s.store.plan(plan_id)
    if not plan:
        raise HTTPException(404, "plan not found")
    return _guard(lambda: s.versus_rule(plan))


@router.get("/{plan_id}")
def one(plan_id: str, request: Request):
    s = request.app.state.service
    plan = s.store.plan(plan_id)
    if not plan:
        raise HTTPException(404, "plan not found")
    return dict(plan=plan, baseline=s.baseline(plan.get("risk", "off")))
