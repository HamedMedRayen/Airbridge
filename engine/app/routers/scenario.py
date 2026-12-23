import json
from fastapi import APIRouter, HTTPException, Request
from .. import config, graph_repo, weather

router = APIRouter(tags=["scenario"])


@router.get("/scenario")
def scenario(request: Request):
    s = request.app.state.service
    g = s.graph
    return dict(meta=g["meta"], source=s.source, warning=s.warning, wind=s.weather.source,
                risk_modes=[dict(id=k, **v) for k, v in weather.MODES.items()],
                airfields=g["airfields"], aircraft=g["aircraft"], aircraft_types=g["aircraft_types"],
                cargo=g["cargo"], needs=g["needs"], stock=g["stock"], events=g["events"], zones=g["zones"],
                counts=dict(waypoints=len(g["waypoints"]), legs=len(g["legs"]), airspaces=len(g["airspaces"])))


@router.get("/weather")
def weather_layer(request: Request):
    s = request.app.state.service
    return s.store.weather


@router.get("/map")
def map_data():
    return json.loads(config.MAP_JSON.read_text(encoding="utf-8"))


@router.get("/validation")
def validation():
    """Results of scripts/validate.py: the model checked against real observations."""
    if not config.VALIDATION_JSON.exists():
        raise HTTPException(404, "no validation results yet: run python scripts/validate.py")
    return json.loads(config.VALIDATION_JSON.read_text(encoding="utf-8"))


@router.post("/reload")
def reload(request: Request):
    s = request.app.state.service
    s.reload()
    return dict(source=s.source, warning=s.warning, wind=s.weather.source)


@router.get("/graph")
def graph_explorer(request: Request, mode: str = "domain", center: str = "LGKL", include_legs: bool = False):
    s = request.app.state.service
    return graph_repo.bloom_graph(s.graph, s.source, mode=mode, center=center, include_legs=include_legs)
