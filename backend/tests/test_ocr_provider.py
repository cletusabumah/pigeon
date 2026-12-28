"""OCR_PROVIDER decides how photos are read, and the app asks the server for it."""
import io

import pytest
from pydantic import ValidationError

from app.config import Settings, settings


def test_our_own_reader_is_the_default(monkeypatch):
    monkeypatch.delenv("OCR_PROVIDER", raising=False)
    assert Settings(_env_file=None).ocr_provider == "pigeon"


def test_a_misspelled_reader_is_noticed_at_the_start():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, ocr_provider="teseract")


@pytest.mark.parametrize("name", ["pigeon", "tesseract", "claude_vision"])
async def test_the_app_can_ask_which_reader_to_use(client, monkeypatch, name):
    monkeypatch.setattr(settings, "ocr_provider", name)
    assert (await client.get("/health")).json() == {"status": "ok", "ocr_provider": name}


async def test_the_server_reads_nothing_when_the_app_does_it(client, sample_png, monkeypatch):
    monkeypatch.setattr(settings, "ocr_provider", "pigeon")
    upload = await client.post("/api/v1/uploads", files={"file": ("sheet.png", io.BytesIO(sample_png), "image/png")})
    response = await client.post(f"/api/v1/uploads/{upload.json()['id']}/process")
    assert response.status_code == 500
    assert "reads photos by itself" in response.json()["detail"]
