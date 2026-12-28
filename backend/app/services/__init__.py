import json
import uuid
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import delete, exists, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.config import settings
from app.models import (
    Event,
    Game,
    GameMove,
    GameStatus,
    MoveSource,
    Player,
    ScoresheetUpload,
    UploadStatus,
)
from app.ocr import get_ocr_provider
from app.parsing import parse_move_lines
from app.pgn.validator import build_pgn, validate_move_sequence
from app.schemas import (
    FieldWithConfidence,
    GameReviewResponse,
    MoveCorrection,
    MoveErrorResponse,
    MovePairReview,
    MoveWithConfidence,
    ReviewUpdateRequest,
    ValidationResponse,
)



class UploadService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.storage_dir = Path(settings.storage_dir)

    async def save_upload(
        self,
        *,
        file_bytes: bytes,
        mime_type: str,
        original_filename: str | None,
        game_id: uuid.UUID | None = None,
    ) -> ScoresheetUpload:
        self.storage_dir.mkdir(parents=True, exist_ok=True)

        upload_id = uuid.uuid4()
        ext = _extension_for_mime(mime_type)
        storage_path = self.storage_dir / f"{upload_id}{ext}"
        storage_path.write_bytes(file_bytes)

        upload = ScoresheetUpload(
            id=upload_id,
            game_id=game_id,
            storage_path=str(storage_path),
            mime_type=mime_type,
            original_filename=original_filename,
            status=UploadStatus.PENDING,
        )
        self.db.add(upload)
        await self.db.commit()
        await self.db.refresh(upload)
        return upload

    async def get_upload(self, upload_id: uuid.UUID) -> ScoresheetUpload | None:
        result = await self.db.execute(
            select(ScoresheetUpload).where(ScoresheetUpload.id == upload_id)
        )
        return result.scalar_one_or_none()

    async def process_upload(self, upload_id: uuid.UUID) -> ScoresheetUpload:
        upload = await self.get_upload(upload_id)
        if upload is None:
            raise ValueError(f"Upload {upload_id} not found")

        upload.status = UploadStatus.PROCESSING
        await self.db.commit()

        try:
            provider = get_ocr_provider()
            image_bytes = Path(upload.storage_path).read_bytes()
            ocr_result = await provider.extract(image_bytes, mime_type=upload.mime_type)
            if not ocr_result.moves:
                ocr_result.moves = parse_move_lines(ocr_result.lines)  # Tesseract returns only text

            upload.ocr_provider = ocr_result.provider
            upload.ocr_raw_json = _ocr_result_to_dict(ocr_result)
            upload.status = UploadStatus.COMPLETED
            upload.ocr_completed_at = datetime.now(UTC)

            if ocr_result.moves:
                game = await self._get_or_create_game(upload, ocr_result)
                upload.game_id = game.id
                await self._apply_ocr_to_game(game, ocr_result)

            await self.db.commit()
            await self.db.refresh(upload)
            return upload
        except Exception as exc:
            upload.status = UploadStatus.FAILED
            upload.error_message = str(exc)
            await self.db.commit()
            await self.db.refresh(upload)
            raise

    async def _get_or_create_game(self, upload: ScoresheetUpload, ocr_result) -> Game:
        if upload.game_id:
            result = await self.db.execute(select(Game).where(Game.id == upload.game_id))
            game = result.scalar_one()
            return game

        game = Game(status=GameStatus.NEEDS_REVIEW, result=ocr_result.header_fields.get("result", "*"))
        self.db.add(game)
        await self.db.flush()
        return game

    async def _apply_ocr_to_game(self, game: Game, ocr_result) -> None:
        headers = ocr_result.header_fields

        if headers.get("event"):
            event = Event(
                name=headers["event"],
                location=headers.get("site"),
                section=headers.get("section"),
            )
            self.db.add(event)
            await self.db.flush()
            game.event_id = event.id

        if headers.get("board"):
            try:
                game.board = int(headers["board"])
            except (TypeError, ValueError):
                pass

        if headers.get("round"):
            try:
                game.round = int(headers["round"])
            except (TypeError, ValueError):
                pass

        if headers.get("white"):
            white = Player(name=headers["white"])
            self.db.add(white)
            await self.db.flush()
            game.white_player_id = white.id

        if headers.get("black"):
            black = Player(name=headers["black"])
            self.db.add(black)
            await self.db.flush()
            game.black_player_id = black.id

        if headers.get("result"):
            game.result = headers["result"]

        await self.db.execute(delete(GameMove).where(GameMove.game_id == game.id))
        for ply, (san, confidence) in enumerate(_in_order_of_play(ocr_result.moves), start=1):
            self.db.add(
                GameMove(game_id=game.id, ply=ply, san=san, confidence=confidence, source=MoveSource.OCR)
            )

        game.status = GameStatus.NEEDS_REVIEW


class ReviewService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_game_for_review(self, game_id: uuid.UUID) -> GameReviewResponse:
        game = await self._load_game(game_id)
        if game is None:
            raise ValueError(f"Game {game_id} not found")

        moves_sans = [m.san for m in game.moves]
        validation = validate_move_sequence(moves_sans)

        header = {
            "white": FieldWithConfidence(
                value=game.white_player.name if game.white_player else None,
                confidence=_avg_confidence(game.moves, color="white"),
            ),
            "black": FieldWithConfidence(
                value=game.black_player.name if game.black_player else None,
                confidence=_avg_confidence(game.moves, color="black"),
            ),
            "event": FieldWithConfidence(
                value=game.event.name if game.event else None,
                confidence=None,
            ),
            "section": FieldWithConfidence(
                value=game.event.section if game.event else None,
                confidence=None,
            ),
            "board": FieldWithConfidence(
                value=str(game.board) if game.board is not None else None,
                confidence=None,
            ),
            "result": FieldWithConfidence(value=game.result, confidence=None),
        }

        move_pairs = _moves_to_pairs(game.moves, validation)
        scoresheet_url = None
        if game.uploads:
            scoresheet_url = f"/api/v1/uploads/{game.uploads[0].id}/image"

        return GameReviewResponse(
            game_id=game.id,
            status=game.status,
            scoresheet_url=scoresheet_url,
            header=header,
            moves=move_pairs,
            validation=ValidationResponse(
                legal=validation.legal,
                legal_through_ply=validation.legal_through_ply,
                errors=[
                    MoveErrorResponse(
                        ply=e.ply, san=e.san, reason=e.reason, alternatives=e.alternatives
                    )
                    for e in validation.errors
                ],
            ),
        )

    async def update_moves(self, game_id: uuid.UUID, payload: ReviewUpdateRequest) -> GameReviewResponse:
        game = await self._load_game(game_id, lock=True)
        if game is None:
            raise ValueError(f"Game {game_id} not found")

        await self.db.execute(delete(GameMove).where(GameMove.game_id == game.id))
        for correction in sorted(payload.moves, key=lambda m: m.ply):
            self.db.add(
                GameMove(
                    game_id=game.id,
                    ply=correction.ply,
                    san=correction.san,
                    confidence=1.0,
                    source=MoveSource.MANUAL,
                )
            )

        if payload.result is not None:
            game.result = payload.result

        if payload.white_name:
            if game.white_player:
                game.white_player.name = payload.white_name
            else:
                white = Player(name=payload.white_name)
                self.db.add(white)
                await self.db.flush()
                game.white_player_id = white.id
        if payload.black_name:
            if game.black_player:
                game.black_player.name = payload.black_name
            else:
                black = Player(name=payload.black_name)
                self.db.add(black)
                await self.db.flush()
                game.black_player_id = black.id
        if payload.event_id is not None:
            result = await self.db.execute(select(Event).where(Event.id == payload.event_id))
            event = result.scalar_one_or_none()
            if event is None:
                raise ValueError(f"Event {payload.event_id} not found")
            game.event_id = payload.event_id
            if payload.section is not None:
                event.section = payload.section
        elif payload.event_name:
            if game.event:
                game.event.name = payload.event_name
                if payload.section is not None:
                    game.event.section = payload.section
            else:
                event = Event(name=payload.event_name, section=payload.section)
                self.db.add(event)
                await self.db.flush()
                game.event_id = event.id
        elif payload.section is not None and game.event:
            game.event.section = payload.section
        if payload.board is not None:
            game.board = payload.board
        if payload.round is not None:
            game.round = payload.round

        game.status = GameStatus.NEEDS_REVIEW
        await self.db.commit()
        self.db.expire(game, ["moves", "event"])
        return await self.get_game_for_review(game_id)

    async def verify_game(self, game_id: uuid.UUID) -> GameReviewResponse:
        game = await self._load_game(game_id, lock=True)
        if game is None:
            raise ValueError(f"Game {game_id} not found")

        moves_sans = [m.san for m in game.moves]
        validation = validate_move_sequence(moves_sans)
        if not validation.legal:
            raise ValueError("Cannot verify game with illegal move sequence")

        white_name = game.white_player.name if game.white_player else "White"
        black_name = game.black_player.name if game.black_player else "Black"
        event_name = game.event.name if game.event else None
        site = game.event.location if game.event else None

        game.pgn = build_pgn(
            white=white_name,
            black=black_name,
            moves=moves_sans,
            result=game.result or "*",
            event=event_name,
            site=site,
            round_num=game.round,
        )
        game.status = GameStatus.VERIFIED
        await self.db.commit()
        return await self.get_game_for_review(game_id)

    async def delete_game(self, game_id: uuid.UUID, *, unsaved_only: bool = False) -> bool:
        """Delete a game for good, with all that only this game had: moves, photos, players and tournament.

        A player with a federation ID stays. With `unsaved_only`, so does a verified game, and this returns False.
        """
        game = await self._load_game(game_id, lock=True)
        if game is None:
            raise ValueError(f"Game {game_id} not found")
        if unsaved_only and game.status == GameStatus.VERIFIED:
            return False

        photos = [Path(upload.storage_path) for upload in game.uploads]
        players = {game.white_player, game.black_player} - {None}
        tournament = game.event.name if game.event else None
        for upload in game.uploads:
            await self.db.delete(upload)
        await self.db.delete(game)
        await self.db.flush()
        for player in players:
            others = select(Game.id).where(or_(Game.white_player_id == player.id, Game.black_player_id == player.id))
            has_id = player.uscf_id or player.fide_id
            if not has_id and (await self.db.execute(others.limit(1))).first() is None:
                await self.db.delete(player)
        if tournament:
            await self._delete_tournament_without_games(tournament)
        await self.db.commit()
        # Last, so that no photo is gone while its game is still there.
        for photo in photos:
            photo.unlink(missing_ok=True)
        return True

    async def _delete_tournament_without_games(self, name: str) -> None:
        """Saving gives every game an event of its own, so a tournament is all events of one name."""
        # When its last two games are deleted at once, the second one waits here until the first one is gone.
        await self.db.execute(select(Event.id).where(Event.name == name).order_by(Event.id).with_for_update())
        its_events = aliased(Event)
        has_games = exists().where(Game.event_id == its_events.id, its_events.name == name)
        await self.db.execute(delete(Event).where(Event.name == name, ~has_games))

    async def get_pgn_export(self, game_id: uuid.UUID) -> tuple[str, str]:
        """Return PGN text and a suggested download filename for a verified game."""
        game = await self._load_game(game_id)
        if game is None:
            raise ValueError(f"Game {game_id} not found")
        if not game.pgn:
            raise ValueError("PGN not available — verify the game first")
        return game.pgn, f"pigeon-{game_id}.pgn"

    async def _load_game(self, game_id: uuid.UUID, *, lock: bool = False) -> Game | None:
        """With `lock`, nobody else can change or delete the game until this request is done."""
        if lock:
            # A write that changes nothing. SELECT … FOR UPDATE would not lock anything in SQLite.
            await self.db.execute(update(Game).where(Game.id == game_id).values(status=Game.status))
        result = await self.db.execute(
            select(Game)
            .where(Game.id == game_id)
            .options(
                selectinload(Game.moves),
                selectinload(Game.event),
                selectinload(Game.white_player),
                selectinload(Game.black_player),
                selectinload(Game.uploads),
            )
        )
        return result.scalar_one_or_none()


def build_process_upload_response(upload: ScoresheetUpload):
    from app.schemas import ProcessUploadResponse, UploadResponse

    ocr_data = upload.ocr_raw_json or {}
    base = UploadResponse.model_validate(upload)
    return ProcessUploadResponse(
        **base.model_dump(),
        raw_text=ocr_data.get("raw_text"),
        lines=ocr_data.get("lines", []),
    )


def _extension_for_mime(mime_type: str) -> str:
    return {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
    }.get(mime_type, ".bin")


def _ocr_result_to_dict(ocr_result) -> dict:
    return {
        "provider": ocr_result.provider,
        "raw_text": ocr_result.raw_text,
        "lines": ocr_result.lines,
        "header_fields": ocr_result.header_fields,
        "moves": [
            {
                "move_number": m.move_number,
                "white": m.white,
                "black": m.black,
                "white_confidence": m.white_confidence,
                "black_confidence": m.black_confidence,
                "raw_text": m.raw_text,
            }
            for m in ocr_result.moves
        ],
        "raw_blocks": ocr_result.raw_blocks,
        "warnings": ocr_result.warnings,
    }


def _avg_confidence(moves: list[GameMove], *, color: str) -> float | None:
    if not moves:
        return None
    if color == "white":
        confidences = [m.confidence for i, m in enumerate(moves) if i % 2 == 0 and m.confidence]
    else:
        confidences = [m.confidence for i, m in enumerate(moves) if i % 2 == 1 and m.confidence]
    if not confidences:
        return None
    return sum(confidences) / len(confidences)


def _in_order_of_play(candidates) -> list[tuple[str, float]]:
    """White and Black in turn. A move that could not be read leaves a gap (""), so that the moves
    after it keep their color and the player is asked what was played.
    """
    moves: list[tuple[str, float]] = []
    gap = ("", 0.0)
    for candidate in candidates:
        blacks_turn = len(moves) % 2 == 1
        if candidate.white:
            if blacks_turn:
                moves.append(gap)
            moves.append((candidate.white, candidate.white_confidence))
        elif candidate.black and not blacks_turn:
            moves.append(gap)
        if candidate.black:
            moves.append((candidate.black, candidate.black_confidence))
    return moves


def _moves_to_pairs(moves: list[GameMove], validation) -> list[MovePairReview]:
    """Build display pairs for the review UI.

    Mirrors validate_move_sequence: the board only advances on moves that
    are actually legal at the current position. An illegal move is flagged
    with its ranked alternatives (from validation.errors) but does NOT
    block validity checks for the moves that follow it -- those are still
    checked against the last-known-good position, so a single OCR mistake
    doesn't make the rest of a correct game look wrong.
    """
    errors_by_ply = {e.ply: e for e in validation.errors}

    def to_move_with_confidence(move) -> MoveWithConfidence:
        error = errors_by_ply.get(move.ply)
        return MoveWithConfidence(
            san=move.san,
            confidence=move.confidence,
            valid=error is None,
            alternatives=error.alternatives if error else [],
        )

    pairs: list[MovePairReview] = []
    move_number = 1
    i = 0
    while i < len(moves):
        white_move = moves[i]
        black_move = moves[i + 1] if i + 1 < len(moves) else None

        pairs.append(
            MovePairReview(
                move_number=move_number,
                white=to_move_with_confidence(white_move),
                black=to_move_with_confidence(black_move) if black_move else MoveWithConfidence(
                    san=None, confidence=None, valid=None
                ),
            )
        )
        move_number += 1
        i += 2

    return pairs
