"""Deleting games."""

import io
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.config import settings
from app.database import async_session
from app.models import GameMove, Player, ScoresheetUpload

REVIEW = {
    "moves": [{"ply": 1, "san": "e4"}, {"ply": 2, "san": "e5"}],
    "result": "1-0",
    "white_name": "Amina",
    "black_name": "Brian",
    "event_name": "Club night",
}


@pytest.fixture(autouse=True)
def photos(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "storage_dir", str(tmp_path))
    return tmp_path


async def _count(model) -> int:
    async with async_session() as db:
        return await db.scalar(select(func.count()).select_from(model))


async def _saved_game(client, sample_png) -> dict:
    game_id = (await client.post("/api/v1/games", json={"result": "1-0"})).json()["id"]
    photo = {"file": ("sheet.png", io.BytesIO(sample_png), "image/png")}
    assert (await client.post(f"/api/v1/uploads?game_id={game_id}", files=photo)).status_code == 200
    assert (await client.patch(f"/api/v1/games/{game_id}/moves", json=REVIEW)).status_code == 200
    assert (await client.post(f"/api/v1/games/{game_id}/verify")).status_code == 200
    return (await client.get(f"/api/v1/games/{game_id}")).json()


@pytest.mark.asyncio
async def test_deleting_a_game_leaves_nothing_of_it(client, sample_png, photos):
    game = await _saved_game(client, sample_png)
    kept = await _saved_game(client, sample_png)
    assert len(list(photos.iterdir())) == 2

    response = await client.delete(f"/api/v1/games/{game['id']}")
    assert response.status_code == 204
    assert (await client.get(f"/api/v1/games/{game['id']}")).status_code == 404
    assert [g["id"] for g in (await client.get("/api/v1/games")).json()] == [kept["id"]]
    # Only the other game's moves, photo and names are left.
    assert await _count(GameMove) == 2
    assert await _count(ScoresheetUpload) == 1
    assert len(list(photos.iterdir())) == 1
    names = {p["id"] for p in (await client.get("/api/v1/players")).json()}
    assert names == {kept["white_player_id"], kept["black_player_id"]}


@pytest.mark.asyncio
async def test_players_with_other_games_or_an_id_stay(client):
    white = (await client.post("/api/v1/players", json={"name": "Amina"})).json()["id"]
    black = (await client.post("/api/v1/players", json={"name": "Brian", "fide_id": "123"})).json()["id"]
    game = (await client.post("/api/v1/games", json={"white_player_id": white, "black_player_id": black})).json()["id"]
    other = (await client.post("/api/v1/games", json={"black_player_id": white})).json()["id"]

    assert (await client.delete(f"/api/v1/games/{game}")).status_code == 204
    assert await _count(Player) == 2
    assert (await client.delete(f"/api/v1/games/{other}")).status_code == 204
    assert [p["name"] for p in (await client.get("/api/v1/players")).json()] == ["Brian"]


@pytest.mark.asyncio
async def test_a_game_can_be_deleted_when_its_photo_is_already_gone(client, sample_png, photos):
    game = await _saved_game(client, sample_png)
    for photo in photos.iterdir():
        photo.unlink()
    assert (await client.delete(f"/api/v1/games/{game['id']}")).status_code == 204


@pytest.mark.asyncio
async def test_a_tournament_goes_with_its_last_game(client, sample_png):
    for name in ("Club night", "Mombasa Open"):  # added by hand, before there were games
        await client.post("/api/v1/events", json={"name": name})
    first, second = await _saved_game(client, sample_png), await _saved_game(client, sample_png)

    async def tournaments():
        return {e["name"] for e in (await client.get("/api/v1/events")).json()}

    await client.delete(f"/api/v1/games/{first['id']}")
    assert await tournaments() == {"Club night", "Mombasa Open"}
    await client.delete(f"/api/v1/games/{second['id']}")
    assert await tournaments() == {"Mombasa Open"}


@pytest.mark.asyncio
async def test_discarding_leaves_a_saved_game_alone(client, sample_png):
    saved = await _saved_game(client, sample_png)
    unsaved = (await client.post("/api/v1/games", json={})).json()["id"]
    await client.patch(f"/api/v1/games/{unsaved}/moves", json={**REVIEW, "event_name": "Half way open"})

    assert (await client.delete(f"/api/v1/games/{saved['id']}?unsaved_only=true")).status_code == 409
    assert (await client.delete(f"/api/v1/games/{unsaved}?unsaved_only=true")).status_code == 204
    assert [g["id"] for g in (await client.get("/api/v1/games")).json()] == [saved["id"]]
    assert [e["name"] for e in (await client.get("/api/v1/events")).json()] == ["Club night"]


@pytest.mark.asyncio
async def test_unknown_games(client):
    assert (await client.delete(f"/api/v1/games/{uuid4()}")).status_code == 404
