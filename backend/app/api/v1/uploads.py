from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.schemas import ProcessUploadResponse, ScanResponse, UploadResponse
from app.services import UploadService, build_process_upload_response
from app.upload_validation import validate_image_upload

router = APIRouter()


async def read_photo(file: UploadFile) -> bytes:
    file_bytes = await file.read()

    try:
        validate_image_upload(mime_type = file.content_type, file_bytes = file_bytes)
    except ValueError as exc:
        raise HTTPException(status_code = 400, detail = str(exc)) from exc

    if len(file_bytes) > settings.max_upload_size_bytes:
        raise HTTPException(status_code = 413, detail = "File too large")
    return file_bytes


@router.post("/uploads", response_model = UploadResponse, status_code = status.HTTP_200_OK)
async def upload_scoresheets(
    file: UploadFile = File(...),
    game_id: UUID | None = None,
    db: AsyncSession = Depends(get_db),
):
    file_bytes = await read_photo(file)
    service = UploadService(db)
    upload = await service.save_upload(
        file_bytes = file_bytes,
        mime_type = file.content_type,
        original_filename = file.filename,
        game_id = game_id,
    )
    return upload


@router.get("/uploads/{upload_id}", response_model=UploadResponse)
async def get_upload(upload_id: UUID, db: AsyncSession = Depends(get_db)):
    service = UploadService(db)
    upload = await service.get_upload(upload_id)
    if upload is None:
        raise HTTPException(status_code = 404, detail = "Upload not found")
    return upload


@router.post("/uploads/{upload_id}/process", response_model=ProcessUploadResponse)
async def process_upload(upload_id: UUID, db: AsyncSession = Depends(get_db)):
    service = UploadService(db)
    try:
        upload = await service.process_upload(upload_id)
        return build_process_upload_response(upload)
    except ValueError as exc:
        raise HTTPException(status_code = 404, detail = str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code = 500, detail = str(exc)) from exc


@router.put("/scans/{scan_id}", response_model=ScanResponse)
async def scan_photo(scan_id: UUID, photo: UploadFile, db: AsyncSession = Depends(get_db)):
    """Read a photo and open its game for review, in one step. The app chooses the id, so sending it again is safe."""
    picture = await read_photo(photo)
    try:
        game_id = await UploadService(db).scan(scan_id, picture, photo.content_type, photo.filename)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    return ScanResponse(game_id=game_id)


@router.get("/uploads/{upload_id}/image")
async def get_upload_image(upload_id: UUID, db: AsyncSession = Depends(get_db)):
    service = UploadService(db)
    upload = await service.get_upload(upload_id)
    if upload is None:
        raise HTTPException(status_code = 404, detail = "Upload not found")

    path = Path(upload.storage_path)
    if not path.exists():
        raise HTTPException(status_code = 404, detail = "Image file not found")

    return FileResponse(path, media_type = upload.mime_type)
