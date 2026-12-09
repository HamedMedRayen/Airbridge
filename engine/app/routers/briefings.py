from fastapi import APIRouter, Request
from pydantic import BaseModel

router = APIRouter(prefix="/briefings", tags=["briefings"])


class Briefing(BaseModel):
    plan_id: str
    persona: str
    question: str = ""
    answer: str


@router.post("")
def save(body: Briefing, request: Request):
    request.app.state.service.store.save_briefing(body.plan_id, body.persona, body.question, body.answer)
    return {"saved": True}
