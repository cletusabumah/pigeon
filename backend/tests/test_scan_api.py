"""Reading a photo on the server in one step."""

import asyncio
import io
from uuid import uuid4

import pytest

from app.config import settings
from app.ocr.base import OcrResult


@pytest.fixture(autouse=True)
def photos(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "storage_dir", str(tmp_path))
    return tmp_path


def _scan(client, scan_id, photo):
    return client.put(f"/api/v1/scans/{scan_id}", files={"photo": ("sheet.png", io.BytesIO(photo), "image/png")})


async def _games(client) -> list[str]:
    return [game["id"] for game in (await client.get("/api/v1/games?game_status=needs_review")).json()]


@pytest.mark.asyncio
async def test_a_photo_opens_its_game_for_review(client, sample_png, photos):
    game_id = (await _scan(client, uuid4(), sample_png)).json()["game_id"]
    assert await _games(client) == [game_id]
    review = (await client.get(f"/api/v1/games/{game_id}/review")).json()
    assert review["header"]["white"]["value"] == "Smith, John"
    assert (await client.get(review["scoresheet_url"])).content == sample_png


@pytest.mark.asyncio
async def test_the_same_photo_sent_again_is_the_same_game(client, sample_png, photos):
    scan_id = uuid4()
    first = await _scan(client, scan_id, sample_png)
    assert (await _scan(client, scan_id, sample_png)).json() == first.json()
    assert len(await _games(client)) == len(list(photos.iterdir())) == 1


@pytest.mark.asyncio
async def test_sent_again_while_it_is_still_being_read(client, sample_png, photos):
    scan_id = uuid4()
    answers = await asyncio.gather(*(_scan(client, scan_id, sample_png) for _ in range(3)))
    assert [answer.status_code for answer in answers] == [200] * 3
    assert {answer.json()["game_id"] for answer in answers} == set(await _games(client))
    assert len(await _games(client)) == len(list(photos.iterdir())) == 1
    [game_id] = await _games(client)
    review = (await client.get(f"/api/v1/games/{game_id}/review")).json()
    assert (await client.get(review["scoresheet_url"])).content == sample_png


@pytest.mark.asyncio
@pytest.mark.parametrize(("fails", "status"), [(True, 500), (False, 422)])
async def test_a_photo_that_cannot_be_read_does_not_stay(client, sample_png, photos, monkeypatch, fails, status):
    class Reader:
        async def extract(self, image_bytes, *, mime_type):
            if fails:
                raise RuntimeError("The reader is not there")
            return OcrResult(provider="test", raw_text="", lines=[])

    monkeypatch.setattr("app.services.get_ocr_provider", Reader)
    assert (await _scan(client, uuid4(), sample_png)).status_code == status
    assert await _games(client) == list(photos.iterdir()) == []
