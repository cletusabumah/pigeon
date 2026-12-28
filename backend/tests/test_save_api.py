"""Saving a checked game in one step."""

import asyncio
import io
import json
from uuid import uuid4

import chess.pgn
import pytest
from sqlalchemy import func, select

from app.config import settings
from app.database import async_session
from app.models import Game, GameMove, ScoresheetUpload

GAME = {
    "moves": ["e4", "e5", "Nf3"],
    "result": "1-0",
    "white_name": "Amina",
    "black_name": "Brian",
    "event_name": "Club night",
    "section": "Open",
    "round": 3,
    "board": 12,
    "date": "2026-12-20",
}


@pytest.fixture(autouse=True)
def photos(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "storage_dir", str(tmp_path))
    return tmp_path


async def _count(model) -> int:
    async with async_session() as db:
        return await db.scalar(select(func.count()).select_from(model))


async def _names(client, what) -> list[str]:
    return sorted(entry["name"] for entry in (await client.get(f"/api/v1/{what}")).json())


def _save(client, game_id, game=GAME, photo=None, **params):
    files = {"photo": ("sheet.png", io.BytesIO(photo), "image/png")} if photo else None
    return client.put(f"/api/v1/games/{game_id}", params=params, data={"game": json.dumps(game)}, files=files)


@pytest.mark.asyncio
async def test_a_game_is_saved_with_everything_at_once(client, sample_png, photos):
    game_id = uuid4()
    assert (await _save(client, game_id, photo=sample_png)).status_code == 204

    game = (await client.get(f"/api/v1/games/{game_id}")).json()
    assert game["status"] == "verified"
    for line in ('[Event "Club night"]', '[Date "2026.12.20"]', '[Round "3"]', '[White "Amina"]', '[Black "Brian"]'):
        assert line in game["pgn"]
    for line in ('[Result "1-0"]', '[Board "12"]', '[Section "Open"]', "1. e4 e5 2. Nf3 1-0"):
        assert line in game["pgn"]
    review = (await client.get(f"/api/v1/games/{game_id}/review")).json()
    assert (await client.get(review["scoresheet_url"])).content == sample_png


@pytest.mark.asyncio
async def test_quotation_marks_in_names_do_not_break_the_pgn(client):
    game_id = uuid4()
    await _save(client, game_id, {"moves": ["e4"], "white_name": 'Amina "Ami" Diallo', "event_name": "A\\B"})

    game = (await client.get(f"/api/v1/games/{game_id}")).json()
    headers = chess.pgn.read_game(io.StringIO(game["pgn"])).headers
    assert (headers["White"], headers["Event"]) == ("Amina 'Ami' Diallo", "A'B")
    assert 'Amina "Ami" Diallo' in await _names(client, "players")


@pytest.mark.asyncio
async def test_a_corrected_version_replaces_the_one_that_it_knows(client, sample_png, photos):
    game_id = uuid4()
    corrected = {"moves": ["d4"], "result": "*", "black_name": "Bryan", "event_name": "Club nights"}
    for _ in range(2):  # sent twice, and nobody notices
        assert (await _save(client, game_id, photo=sample_png)).status_code == 204
    assert (await _save(client, game_id, corrected, photo=sample_png)).status_code == 409

    corrected["replaces"] = (await client.get(f"/api/v1/games/{game_id}")).json()["pgn"]
    for _ in range(2):
        assert (await _save(client, game_id, corrected, photo=sample_png)).status_code == 204
    # The first version comes once more, after a long way through the network.
    assert (await _save(client, game_id, photo=sample_png)).status_code == 409

    [game] = (await client.get("/api/v1/games")).json()
    assert (game["result"], game["round"], game["board"], game["white_player_id"]) == ("*", None, None, None)
    assert '[White "?"]' in game["pgn"] and '[Date "????.??.??"]' in game["pgn"]
    assert await _count(GameMove) == 1
    # Nothing of the first version is left.
    assert await _names(client, "players") == ["Bryan"]
    assert await _names(client, "events") == ["Club nights"]
    assert await _count(ScoresheetUpload) == len(list(photos.iterdir())) == 1


@pytest.mark.asyncio
async def test_a_game_that_was_read_here_keeps_its_photo(client, sample_png, photos):
    upload = (await client.post("/api/v1/uploads", files={"file": ("a.png", sample_png, "image/png")})).json()
    game_id = (await client.post(f"/api/v1/uploads/{upload['id']}/process")).json()["game_id"]
    # Names that were read wrongly can be cleared.
    assert (await _save(client, game_id, {"moves": ["e4"]})).status_code == 204

    [game] = (await client.get("/api/v1/games")).json()
    assert (game["status"], game["white_player_id"], game["event_id"]) == ("verified", None, None)
    assert await _names(client, "players") == await _names(client, "events") == []
    assert len(list(photos.iterdir())) == 1


@pytest.mark.asyncio
async def test_names_that_other_games_have_stay_the_same_there(client):
    player = (await client.post("/api/v1/players", json={"name": "Amina"})).json()["id"]
    event = (await client.post("/api/v1/events", json={"name": "Club night"})).json()["id"]
    one, two = [
        (await client.post("/api/v1/games", json={"white_player_id": player, "event_id": event})).json()["id"]
        for _ in range(2)
    ]
    corrected = {"moves": ["e4"], "white_name": "Aminata", "event_name": "Club night", "section": "U16"}
    await _save(client, one, corrected)
    pgn = (await client.get(f"/api/v1/games/{one}")).json()["pgn"]
    await _save(client, one, {**corrected, "event_name": "Open", "replaces": pgn})

    other = (await client.get(f"/api/v1/games/{two}")).json()
    assert (other["white_player_id"], other["event_id"]) == (player, event)
    assert (await client.get(f"/api/v1/events/{event}")).json()["section"] is None
    assert await _names(client, "players") == ["Amina", "Aminata"]
    assert await _names(client, "events") == ["Club night", "Open"]


@pytest.mark.asyncio
async def test_another_device_does_not_save_over_it(client, sample_png):
    waiting, discarded = [
        (await client.put(f"/api/v1/scans/{uuid4()}", files={"photo": ("a.png", sample_png, "image/png")})).json()["game_id"]
        for _ in range(2)
    ]
    await client.delete(f"/api/v1/games/{discarded}?unsaved_only=true")
    assert (await _save(client, waiting, unsaved_only=True)).status_code == 204

    for game_id in (waiting, discarded):
        assert (await _save(client, game_id, {"moves": ["d4"]}, unsaved_only=True)).status_code == 409
    [game] = (await client.get("/api/v1/games")).json()
    assert '[White "Amina"]' in game["pgn"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("game", "photo", "status"),
    [
        ({"moves": ["e4", "e4"], "white_name": "Amina"}, None, 400),
        ({"moves": ["e4"], "result": "2-0"}, None, 422),
        ({"moves": ["e4"], "white_name": "Amina"}, b"no picture", 400),
    ],
)
async def test_what_cannot_be_saved_leaves_nothing_behind(client, photos, game, photo, status):
    assert (await _save(client, uuid4(), game, photo)).status_code == status
    assert await _count(Game) == 0
    assert await _names(client, "players") == list(photos.iterdir()) == []


@pytest.mark.asyncio
async def test_two_tabs_save_the_same_game_at_once(client, sample_png, photos):
    game_id = uuid4()
    answers = await asyncio.gather(*(_save(client, game_id, photo=sample_png) for _ in range(4)))
    assert [answer.status_code for answer in answers] == [204] * 4
    assert await _count(Game) == await _count(ScoresheetUpload) == len(list(photos.iterdir())) == 1
    assert await _names(client, "players") == ["Amina", "Brian"]
