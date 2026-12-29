import pytest
from openai import APIConnectionError

from app.services.embeddings.base_provider import EmbeddingError
from app.services.embeddings.openai_provider import OpenAIEmbeddingProvider
from tests.fakes import FakeEmbeddingProvider


def test_fake_provider_is_deterministic():
    provider = FakeEmbeddingProvider(dimension=16)

    first = provider.embed_text("cold chain temperature excursion")
    second = provider.embed_text("cold chain temperature excursion")

    assert first == second


def test_fake_provider_reports_configured_dimension():
    provider = FakeEmbeddingProvider(dimension=32)

    vector = provider.embed_text("anything")

    assert provider.dimension == 32
    assert len(vector) == 32


def test_fake_provider_preserves_batch_order():
    provider = FakeEmbeddingProvider(dimension=8)

    texts = ["alpha", "beta", "gamma"]
    vectors = provider.embed_texts(texts)

    assert len(vectors) == 3
    assert vectors[0] == provider.embed_text("alpha")
    assert vectors[2] == provider.embed_text("gamma")


def test_fake_provider_similar_texts_are_closer_than_dissimilar_ones():
    provider = FakeEmbeddingProvider(dimension=32)

    def cosine(a, b):
        return sum(x * y for x, y in zip(a, b))

    base = provider.embed_text("cold chain temperature excursion sop")
    similar = provider.embed_text("cold chain temperature excursion policy")
    unrelated = provider.embed_text("quarterly procurement budget review")

    assert cosine(base, similar) > cosine(base, unrelated)


def test_fake_provider_raises_embedding_error_when_configured_to_fail():
    provider = FakeEmbeddingProvider(dimension=8, fail_on={"boom"})

    with pytest.raises(EmbeddingError):
        provider.embed_text("boom")


def test_openai_provider_requires_api_key(monkeypatch):
    monkeypatch.setattr(
        "app.core.config.settings.OPENAI_API_KEY",
        None,
        raising=False,
    )

    with pytest.raises(EmbeddingError):
        OpenAIEmbeddingProvider(api_key="")


def test_openai_provider_returns_embeddings_in_request_order(monkeypatch):
    captured_kwargs = {}
    recorded_usage = []

    class _FakeEmbeddingItem:
        def __init__(self, index, embedding):
            self.index = index
            self.embedding = embedding

    class _FakeResponse:
        def __init__(self, items):
            self.data = items

    class _FakeEmbeddingsResource:
        def create(self, model, input, dimensions):
            captured_kwargs.update(
                {"model": model, "input": input, "dimensions": dimensions}
            )
            # Return out of order to prove the provider re-sorts by index.
            return _FakeResponse(
                [
                    _FakeEmbeddingItem(1, [0.2, 0.2]),
                    _FakeEmbeddingItem(0, [0.1, 0.1]),
                ]
            )

    class _FakeOpenAIClient:
        def __init__(self, api_key, timeout):
            self.embeddings = _FakeEmbeddingsResource()

    monkeypatch.setattr(
        "app.services.embeddings.openai_provider.OpenAI",
        _FakeOpenAIClient,
    )
    monkeypatch.setattr(
        "app.services.embeddings.openai_provider.record_openai_usage",
        lambda **kwargs: recorded_usage.append(kwargs),
    )

    provider = OpenAIEmbeddingProvider(
        model="text-embedding-3-small",
        dimension=2,
        api_key="fake-key",
    )

    result = provider.embed_texts(["first", "second"])

    assert result == [[0.1, 0.1], [0.2, 0.2]]
    assert captured_kwargs == {
        "model": "text-embedding-3-small",
        "input": ["first", "second"],
        "dimensions": 2,
    }
    assert recorded_usage[0]["operation"] == "embeddings"
    assert recorded_usage[0]["model"] == "text-embedding-3-small"
    assert recorded_usage[0]["outcome"] == "success"
    assert recorded_usage[0]["input_tokens"] is None
    assert recorded_usage[0]["output_tokens"] is None
    assert recorded_usage[0]["duration_seconds"] >= 0


def test_openai_provider_records_available_embedding_usage(monkeypatch):
    recorded_usage = []

    class _FakeEmbeddingItem:
        index = 0
        embedding = [0.1]

    class _FakeUsage:
        prompt_tokens = 12

    class _FakeResponse:
        data = [_FakeEmbeddingItem()]
        usage = _FakeUsage()

    class _FakeEmbeddingsResource:
        def create(self, model, input, dimensions):
            return _FakeResponse()

    class _FakeOpenAIClient:
        def __init__(self, api_key, timeout):
            self.embeddings = _FakeEmbeddingsResource()

    monkeypatch.setattr(
        "app.services.embeddings.openai_provider.OpenAI",
        _FakeOpenAIClient,
    )
    monkeypatch.setattr(
        "app.services.embeddings.openai_provider.record_openai_usage",
        lambda **kwargs: recorded_usage.append(kwargs),
    )

    provider = OpenAIEmbeddingProvider(api_key="fake-key", dimension=1)

    assert provider.embed_texts(["hello"]) == [[0.1]]
    assert len(recorded_usage) == 1
    assert recorded_usage[0]["operation"] == "embeddings"
    assert recorded_usage[0]["model"] == provider._model
    assert recorded_usage[0]["outcome"] == "success"
    assert recorded_usage[0]["input_tokens"] == 12
    assert recorded_usage[0]["output_tokens"] is None
    assert recorded_usage[0]["duration_seconds"] >= 0


def test_openai_provider_wraps_provider_errors(monkeypatch):
    recorded_usage = []
    class _FailingEmbeddingsResource:
        def create(self, model, input, dimensions):
            raise APIConnectionError(request=None)

    class _FakeOpenAIClient:
        def __init__(self, api_key, timeout):
            self.embeddings = _FailingEmbeddingsResource()

    monkeypatch.setattr(
        "app.services.embeddings.openai_provider.OpenAI",
        _FakeOpenAIClient,
    )
    monkeypatch.setattr(
        "app.services.embeddings.openai_provider.record_openai_usage",
        lambda **kwargs: recorded_usage.append(kwargs),
    )

    provider = OpenAIEmbeddingProvider(api_key="fake-key", dimension=4)

    with pytest.raises(EmbeddingError):
        provider.embed_texts(["hello"])

    assert recorded_usage[0]["operation"] == "embeddings"
    assert recorded_usage[0]["model"] == provider._model
    assert recorded_usage[0]["outcome"] == "error"
    assert "input_tokens" not in recorded_usage[0]
    assert "output_tokens" not in recorded_usage[0]
    assert recorded_usage[0]["duration_seconds"] >= 0


def test_openai_provider_batches_large_requests(monkeypatch):
    batch_sizes = []

    class _FakeEmbeddingItem:
        def __init__(self, index, embedding):
            self.index = index
            self.embedding = embedding

    class _FakeResponse:
        def __init__(self, items):
            self.data = items

    class _FakeEmbeddingsResource:
        def create(self, model, input, dimensions):
            batch_sizes.append(len(input))
            return _FakeResponse(
                [
                    _FakeEmbeddingItem(i, [0.0])
                    for i in range(len(input))
                ]
            )

    class _FakeOpenAIClient:
        def __init__(self, api_key, timeout):
            self.embeddings = _FakeEmbeddingsResource()

    monkeypatch.setattr(
        "app.services.embeddings.openai_provider.OpenAI",
        _FakeOpenAIClient,
    )
    monkeypatch.setattr(
        "app.services.embeddings.openai_provider._BATCH_SIZE",
        3,
    )

    provider = OpenAIEmbeddingProvider(api_key="fake-key", dimension=1)
    result = provider.embed_texts([f"text-{i}" for i in range(7)])

    assert len(result) == 7
    assert batch_sizes == [3, 3, 1]
