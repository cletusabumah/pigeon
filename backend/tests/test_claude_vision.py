import json

import httpx
import pytest

from app.config import Settings
from app.ocr import claude_vision
from app.ocr.claude_vision import ClaudeVisionOcrProvider

GAME = {
    "event": "Test Open",
    "white": "Player A",
    "result": "1-0",
    "moves": [{"move_number": 1, "white": "e4", "white_confidence": 0.9, "black": "e5", "black_confidence": 0.4}],
}


def answer_with(monkeypatch, *, stop_reason="end_turn"):
    """Stand in for the Claude API and record what was sent to it."""
    sent = {}

    async def post(self, url, headers, json):
        sent.update(headers=headers, body=json)
        content = [{"type": "thinking", "thinking": ""}, {"type": "text", "text": json_text}]
        return httpx.Response(200, json={"content": content, "stop_reason": stop_reason}, request=httpx.Request("POST", url))

    json_text = json.dumps(GAME)
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    return sent


def test_api_key_can_be_set_in_the_env_file(tmp_path, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    env_file = tmp_path / ".env"
    env_file.write_text("ANTHROPIC_API_KEY=from-env-file\n")
    monkeypatch.setattr(claude_vision, "settings", Settings(_env_file=env_file))
    assert ClaudeVisionOcrProvider().api_key == "from-env-file"


async def test_reads_the_moves_after_the_thinking_block(monkeypatch):
    sent = answer_with(monkeypatch)
    result = await ClaudeVisionOcrProvider(api_key="k").extract(b"photo", mime_type="image/jpeg")
    assert [(m.white, m.black) for m in result.moves] == [("e4", "e5")]
    assert result.header_fields["event"] == "Test Open"
    # Enough room for the JSON of a long game; 1,500 used to cut games off around move 30.
    assert sent["body"]["max_tokens"] >= 8000


async def test_an_unfinished_answer_is_an_error_not_an_empty_game(monkeypatch):
    answer_with(monkeypatch, stop_reason="max_tokens")
    with pytest.raises(RuntimeError, match="did not finish"):
        await ClaudeVisionOcrProvider(api_key="k").extract(b"photo", mime_type="image/jpeg")
