import pytest

from app.ai.intent_engine import IntentEngine


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("Which procurement requests require attention?", IntentEngine.PROCUREMENT_STATUS),
        ("Show pending procurement requests", IntentEngine.PROCUREMENT_STATUS),
        ("Show inventory risks.", IntentEngine.RISK_SUMMARY),
        ("Can we order 100 pallets of COVID Vaccine A?", IntentEngine.PROCUREMENT),
        # The message built by ProcurementAnalysisService must keep running
        # the full procurement plan.
        (
            "Analyze procurement request for 500 units of COVID Vaccine A in December.",
            IntentEngine.PROCUREMENT,
        ),
    ],
)
def test_detects_procurement_status_separately_from_decisions(message, expected):
    assert IntentEngine.detect(message) == expected
