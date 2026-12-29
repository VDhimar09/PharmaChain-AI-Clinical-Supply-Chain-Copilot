from datetime import date
from datetime import timedelta

import pytest

from app.models.inventory import Inventory


@pytest.mark.parametrize(
    ("days_to_expiry", "available", "expected"),
    [
        (-1, 146, "Expired"),
        (-1, 0, "Expired"),
        (0, 800, "Expiring Soon"),
        (30, 800, "Expiring Soon"),
        (31, 800, "In Stock"),
        (31, 500, "Low Stock"),
        (31, 100, "Critical"),
    ],
)
def test_status_separates_expired_from_expiring(days_to_expiry, available, expected):
    item = Inventory(
        available_quantity=available,
        expiry_date=date.today() + timedelta(days=days_to_expiry),
    )

    assert item.status == expected
