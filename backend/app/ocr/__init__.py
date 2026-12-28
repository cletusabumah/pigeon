"""Which reader turns a photo of a scoresheet into moves.

It is chosen here, not in the app: set OCR_PROVIDER in backend/.env and restart the server. The
app asks for it (GET /health) and follows, so users never have to choose.

  pigeon         The app's own reader, and the default. It runs in the browser: scans are free, and the
                 photo stays on the device. The server has nothing to read.
  tesseract      On the server. For printed text, because it cannot read handwriting.
  claude_vision  On the server, with a large language model. Every scan costs money, and it needs
                 ANTHROPIC_API_KEY in backend/.env.
  mock           For tests: always the same sample game.

The GitHub Pages version has no server. See scan-service/SETUP.md for the setting there.
"""
from app.config import settings
from app.ocr.base import OcrProvider


def get_ocr_provider() -> OcrProvider:
    """The reader on this server."""
    if settings.ocr_provider == "tesseract":
        from app.ocr.tesseract import TesseractOcrProvider

        return TesseractOcrProvider()

    if settings.ocr_provider == "claude_vision":
        from app.ocr.claude_vision import ClaudeVisionOcrProvider

        return ClaudeVisionOcrProvider()

    if settings.ocr_provider == "mock":
        from app.ocr.mock import MockOcrProvider

        return MockOcrProvider()

    raise RuntimeError("The app reads photos by itself (OCR_PROVIDER=pigeon), so there is no reader on this server.")
