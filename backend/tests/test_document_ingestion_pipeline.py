import uuid

import pytest

from app.core.config import settings
from app.models.document import DocumentStatus
from app.services.chunking_service import ChunkingService
from app.services.document_service import DocumentService
from app.services.document_service import DocumentValidationError
from app.services.embeddings.base_provider import EmbeddingError
from app.services.storage.local import LocalDocumentStorage
from tests.fakes import FakeEmbeddingProvider
from tests.fakes import build_minimal_pdf


class FakeDatabase:
    def __init__(self) -> None:
        self.rollbacks = 0

    def rollback(self) -> None:
        self.rollbacks += 1


class LocalFakeEmbeddingProvider(FakeEmbeddingProvider):
    @property
    def profile(self) -> str:
        return "local"


class FailingEmbeddingProvider(FakeEmbeddingProvider):
    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        raise EmbeddingError("Simulated embedding failure.")


class ShortEmbeddingBatchProvider(FakeEmbeddingProvider):
    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return []


class WrongDimensionEmbeddingProvider(FakeEmbeddingProvider):
    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [[0.0] for _ in texts]


def _install_repository_fakes(monkeypatch):
    state = {
        "documents": [],
        "chunks": [],
        "statuses": [],
    }

    def create_document(db, document):
        state["documents"].append(document)
        return document

    def update_status(
        db,
        document,
        status,
        failure_reason=None,
        page_count=None,
    ):
        document.status = status
        document.failure_reason = failure_reason
        if page_count is not None:
            document.page_count = page_count
        state["statuses"].append(status)
        return document

    def bulk_create_chunks(db, chunks):
        state["chunks"].extend(chunks)
        return chunks

    def delete_document_chunks(db, document_id):
        state["chunks"][:] = [
            chunk
            for chunk in state["chunks"]
            if chunk.document_id != document_id
        ]

    monkeypatch.setattr(
        "app.services.document_service.DocumentRepository.create",
        create_document,
    )
    monkeypatch.setattr(
        "app.services.document_service.DocumentRepository.update_status",
        update_status,
    )
    monkeypatch.setattr(
        "app.services.document_service.DocumentChunkRepository.bulk_create",
        bulk_create_chunks,
    )
    monkeypatch.setattr(
        "app.services.document_service.DocumentChunkRepository.delete_by_document_id",
        delete_document_chunks,
    )

    return state


def _service(tmp_path, provider):
    return DocumentService(
        db=FakeDatabase(),
        embedding_provider=provider,
        chunking_service=ChunkingService(
            chunk_size=1000,
            chunk_overlap=50,
            min_chunk_size=10,
        ),
        storage=LocalDocumentStorage(tmp_path),
    )


@pytest.mark.parametrize(
    ("provider_type", "profile", "vector_attribute"),
    [
        (FakeEmbeddingProvider, "openai", "embedding"),
        (LocalFakeEmbeddingProvider, "local", "local_embedding"),
    ],
)
def test_upload_processes_pdf_and_persists_page_aware_embeddings(
    monkeypatch,
    tmp_path,
    provider_type,
    profile,
    vector_attribute,
):
    state = _install_repository_fakes(monkeypatch)
    provider = provider_type(dimension=settings.RAG_EMBEDDING_DIMENSION)
    pdf_bytes = build_minimal_pdf(
        [
            "Store vaccines between 2C and 8C.",
            "Log temperature excursions within one hour.",
        ]
    )

    document = _service(tmp_path, provider).upload_document(
        file_bytes=pdf_bytes,
        original_filename="Cold_Chain_SOP.pdf",
        mime_type="application/pdf",
        uploaded_by=uuid.uuid4(),
    )

    assert document.status == DocumentStatus.COMPLETED
    assert document.page_count == 2
    assert document.failure_reason is None
    assert state["statuses"] == [
        DocumentStatus.PROCESSING,
        DocumentStatus.COMPLETED,
    ]
    assert len(state["chunks"]) == 2
    assert {chunk.page_number for chunk in state["chunks"]} == {1, 2}
    assert all(chunk.embedding_profile == profile for chunk in state["chunks"])
    assert all(
        len(getattr(chunk, vector_attribute)) == settings.RAG_EMBEDDING_DIMENSION
        for chunk in state["chunks"]
    )
    other_vector_attribute = (
        "local_embedding" if vector_attribute == "embedding" else "embedding"
    )
    assert all(
        getattr(chunk, other_vector_attribute) is None
        for chunk in state["chunks"]
    )


@pytest.mark.parametrize(
    ("file_bytes", "filename", "mime_type"),
    [
        (b"", "empty.pdf", "application/pdf"),
        (b"plain text", "notes.pdf", "application/pdf"),
        (build_minimal_pdf(["Valid PDF"]), "notes.txt", "application/pdf"),
        (build_minimal_pdf(["Valid PDF"]), "notes.pdf", "text/plain"),
    ],
)
def test_upload_rejects_invalid_documents_before_persisting(
    monkeypatch,
    tmp_path,
    file_bytes,
    filename,
    mime_type,
):
    state = _install_repository_fakes(monkeypatch)

    with pytest.raises(DocumentValidationError):
        _service(
            tmp_path,
            FakeEmbeddingProvider(dimension=settings.RAG_EMBEDDING_DIMENSION),
        ).upload_document(
            file_bytes=file_bytes,
            original_filename=filename,
            mime_type=mime_type,
            uploaded_by=None,
        )

    assert state["documents"] == []
    assert state["chunks"] == []


def test_valid_pdf_without_extractable_text_is_marked_failed(
    monkeypatch,
    tmp_path,
):
    state = _install_repository_fakes(monkeypatch)

    document = _service(
        tmp_path,
        FakeEmbeddingProvider(dimension=settings.RAG_EMBEDDING_DIMENSION),
    ).upload_document(
        file_bytes=build_minimal_pdf(["   "]),
        original_filename="blank.pdf",
        mime_type="application/pdf",
        uploaded_by=None,
    )

    assert document.status == DocumentStatus.FAILED
    assert document.failure_reason == "No extractable text was found in the document."
    assert state["chunks"] == []


@pytest.mark.parametrize(
    ("provider_type", "failure_reason"),
    [
        (FailingEmbeddingProvider, "Simulated embedding failure."),
        (ShortEmbeddingBatchProvider, "unexpected number of vectors"),
        (WrongDimensionEmbeddingProvider, "unexpected vector dimension"),
    ],
)
def test_embedding_failures_mark_document_failed_without_persisting_chunks(
    monkeypatch,
    tmp_path,
    provider_type,
    failure_reason,
):
    state = _install_repository_fakes(monkeypatch)
    db = FakeDatabase()
    service = DocumentService(
        db=db,
        embedding_provider=provider_type(
            dimension=settings.RAG_EMBEDDING_DIMENSION
        ),
        chunking_service=ChunkingService(
            chunk_size=1000,
            chunk_overlap=50,
            min_chunk_size=10,
        ),
        storage=LocalDocumentStorage(tmp_path),
    )

    document = service.upload_document(
        file_bytes=build_minimal_pdf(["Stable embedding input."]),
        original_filename="embedding-error.pdf",
        mime_type="application/pdf",
        uploaded_by=None,
    )

    assert document.status == DocumentStatus.FAILED
    assert failure_reason in document.failure_reason
    assert state["chunks"] == []
    assert state["statuses"] == [
        DocumentStatus.PROCESSING,
        DocumentStatus.FAILED,
    ]
    assert db.rollbacks == 1
