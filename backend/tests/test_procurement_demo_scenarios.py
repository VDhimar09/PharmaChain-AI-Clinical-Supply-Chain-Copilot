"""Procurement decisions for the seeded catalogue plus the demo shipments.

Mirrors the inbound rows of `scripts/demo/insert_demo_shipments.sql`. All rows
live in an outer transaction that is rolled back, so nothing is saved.
"""

import uuid
from datetime import datetime

import pytest
from sqlalchemy.orm import Session

from app.core.database import engine
from app.models.inventory import Inventory
from app.models.product import Product
from app.models.shipment import Shipment
from app.models.warehouse_zone import WarehouseZone
from app.services.procurement_analysis_service import ProcurementAnalysisService
from app.services.seed_data_service import SeedDataService

DEMO_INBOUND = (
    (400, "In Transit"),
    (300, "In Transit"),
    (500, "Delayed"),
    (250, "Delayed"),
)


@pytest.fixture
def demo_db():
    with engine.connect() as connection:
        outer = connection.begin()
        # Seeding commits; savepoints keep those commits inside `outer`.
        session = Session(
            bind=connection, join_transaction_mode="create_savepoint"
        )
        try:
            # Start from an empty catalogue so leftovers cannot skew results.
            for model in (Shipment, Inventory):
                session.query(model).delete()
            SeedDataService.seed_demo_data(session)
            for payload in SeedDataService._warehouse_zone_payloads():
                session.query(WarehouseZone).filter_by(name=payload.name).update(
                    payload.model_dump()
                )

            influenza = session.query(Product).filter_by(sku="VAC-AZ-014").one()
            for quantity, status in DEMO_INBOUND:
                session.add(
                    Shipment(
                        shipment_number=f"T-{uuid.uuid4().hex[:10]}",
                        shipment_type="INBOUND",
                        product_id=influenza.id,
                        supplier_id=influenza.supplier_id,
                        quantity=quantity,
                        status=status,
                        expected_arrival=datetime(2027, 1, 1),
                    )
                )
            session.commit()
            yield session
        finally:
            session.close()
            outer.rollback()


@pytest.mark.parametrize(
    ("sku", "quantity", "decision", "incoming_units"),
    [
        ("MED-NOV-031", 100, "APPROVE", 0),
        ("MED-NOV-031", 600, "REJECT", 0),
        ("VAC-AZ-014", 1, "REJECT", 1450),
        ("VAC-AZ-014", 100, "REJECT", 1450),
    ],
)
def test_demo_decisions(demo_db, sku, quantity, decision, incoming_units):
    product = demo_db.query(Product).filter_by(sku=sku).one()

    result = ProcurementAnalysisService(demo_db).analyze(
        product_id=product.id,
        supplier_id=product.supplier_id,
        requested_quantity=quantity,
    )

    assert result["decision"] == decision
    assert result["evidence"]["shipments"]["incoming_units"] == incoming_units
