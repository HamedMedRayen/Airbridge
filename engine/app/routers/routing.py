from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from .. import routing

router = APIRouter(prefix="/routes", tags=["routing"])


class RouteRequest(BaseModel):
    origin: str
    destination: str
    aircraft_type: str = "A400M"
    events: list[str] = []
    risk: str = "off"


@router.post("/compare")
def compare(body: RouteRequest, request: Request):
    """Runs Dijkstra and Bellman-Ford on the same network and reports the work each one did."""
    s = request.app.state.service
    try:
        world = s.world(body.events, body.risk)
        t = world.types[body.aircraft_type]
        origin = world.airfields[body.origin]
        world.airfields[body.destination]
    except (KeyError, ValueError) as exc:
        raise HTTPException(400, f"unknown value: {exc}")
    adj = world.adjacency(t, origin["id"])
    results = {}
    for name, fn in (("dijkstra", routing.dijkstra), ("bellman_ford", routing.bellman_ford)):
        result, ms = routing.timed(fn, adj, body.origin, body.destination)
        if result:
            result.update(ms=ms, km=round(result["km"]), coords=world.coords(result["path"]),
                          hours=round(result["hours"], 3))
        results[name] = result
    return dict(found=bool(results["dijkstra"]), **results)
