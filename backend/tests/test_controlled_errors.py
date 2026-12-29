"""Failures must reach the browser as controlled, CORS-readable responses."""

import inspect
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import ProgrammingError

from app.ai.exceptions import ToolExecutionException
from app.api.documents import upload_document
from app.core.database import get_db
from app.dependencies.auth import get_current_user
from app.main import app
from app.services.procurement_ai_service import ProcurementEvaluationError
from app.services.storage.base import StorageOperationError
from tests.fakes import build_minimal_pdf


ORIGIN = "http://localhost:5173"


@pytest.fixture
def client():
    # Not used as a context manager, so app startup (seeding) never runs.
    app.dependency_overrides[get_db] = lambda: SimpleNamespace()
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(
        id=uuid4(),
        email="user@example.com",
        full_name="Test User",
        role=SimpleNamespace(
            name="Tester",
            permissions=[
                SimpleNamespace(name=name)
                for name in ("documents.read", "documents.upload", "copilot.use")
            ],
        ),
    )
    try:
        yield TestClient(
            app,
            headers={"Origin": ORIGIN},
            raise_server_exceptions=False,
        )
    finally:
        app.dependency_overrides.clear()


def _raise(exc):
    def raiser(*args, **kwargs):
        raise exc

    return raiser


def _programming_error(pgcode):
    orig = Exception("column documents.storage_backend does not exist")
    orig.pgcode = pgcode
    return ProgrammingError("SELECT 1", {}, orig)


def test_schema_drift_is_a_readable_503(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.document_service.DocumentService.get_documents",
        _raise(_programming_error("42703")),
    )

    response = client.get("/api/documents/")

    assert response.status_code == 503
    assert "database migration" in response.json()["detail"]
    assert "storage_backend" not in response.text
    assert response.headers["access-control-allow-origin"] == ORIGIN


def test_other_sql_errors_stay_unhandled_500s(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.document_service.DocumentService.get_documents",
        _raise(_programming_error("42601")),
    )

    assert client.get("/api/documents/").status_code == 500


def test_storage_failure_on_upload_is_a_503(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.document_service.DocumentService.upload_document",
        _raise(StorageOperationError("bucket secret-name denied")),
    )

    response = client.post(
        "/api/documents/upload",
        files={"file": ("sop.pdf", build_minimal_pdf(["x"]), "application/pdf")},
    )

    assert response.status_code == 503
    assert "secret-name" not in response.text


def test_upload_runs_in_the_threadpool():
    assert not inspect.iscoroutinefunction(upload_document)


@pytest.mark.parametrize(
    ("cause", "status_code", "text"),
    [
        (
            ValueError("Procurement evaluation requires a product name."),
            422,
            "product name and a quantity",
        ),
        (
            ProcurementEvaluationError("Product 'X' not found", 404),
            404,
            "Product 'X' not found",
        ),
        (RuntimeError("password=hunter2"), 503, "could not be gathered"),
    ],
)
def test_copilot_tool_failures_are_controlled(
    client, monkeypatch, cause, status_code, text
):
    error = ToolExecutionException("Tool execution failed.")
    error.__cause__ = cause
    monkeypatch.setattr(
        "app.api.ai.GroundedCopilotService.chat",
        _raise(error),
    )

    response = client.post("/api/ai/copilot/chat", json={"message": "hi"})

    assert response.status_code == status_code
    assert text in response.json()["detail"]
    assert "hunter2" not in response.text
