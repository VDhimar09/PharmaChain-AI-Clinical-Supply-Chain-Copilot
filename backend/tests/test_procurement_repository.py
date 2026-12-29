"""Procurement evidence must match what Inventory and Shipments show."""

import uuid
from datetime import date
from datetime import datetime
from datetime import timedelta

import pytest

from app.core.database import SessionLocal
from app.models.inventory import Inventory
from app.models.product import Product
from app.models.shipment import Shipment
from app.models.supplier import Supplier
from app.models.warehouse_zone import WarehouseZone
from app.repositories.inventory_repository import InventoryRepository
from app.repositories.procurement_repository import ProcurementRepository


@pytest.fixture
def db():
    # Nothing is committed: every row disappears with the rollback.
    session = SessionLocal()
    try:
        yield session
    finally:
        session.rollback()
        session.close()


@pytest.fixture
def make(db):
    tag = uuid.uuid4().hex[:8]
    supplier = Supplier(
        name=f"Supplier {tag}",
        country="UK",
        contact_person="Contact",
        email=f"{tag}@example.test",
        phone="0",
        lead_time_days=5,
        reliability_score=0.9,
    )
    zone = WarehouseZone(
        name=f"Zone {tag}",
        zone_type="Cold Chain",
        capacity_units=1000,
        occupied_units=100,
        temperature_min=2,
        temperature_max=8,
    )
    db.add_all([supplier, zone])
    db.flush()

    class Make:
        def product(self):
            product = Product(
                sku=f"SKU-{uuid.uuid4().hex[:8]}",
                name="Test vaccine",
                category="Vaccine",
                description="",
                dosage_form="Injection",
                unit_of_measure="unit",
                temperature_min=2,
                temperature_max=8,
                shelf_life_days=100,
                safety_stock=50,
                supplier_id=supplier.id,
            )
            db.add(product)
            db.flush()
            return product

        def batch(self, product, available, days_to_expiry=90):
            db.add(
                Inventory(
                    product_id=product.id,
                    zone_id=zone.id,
                    batch_number=uuid.uuid4().hex[:8],
                    quantity=available,
                    reserved_quantity=0,
                    available_quantity=available,
                    expiry_date=date.today() + timedelta(days=days_to_expiry),
                )
            )
            db.flush()

        def shipment(self, product, shipment_type, status, quantity):
            db.add(
                Shipment(
                    shipment_number=f"T-{uuid.uuid4().hex[:10]}",
                    shipment_type=shipment_type,
                    product_id=product.id,
                    supplier_id=supplier.id,
                    quantity=quantity,
                    status=status,
                    expected_arrival=datetime(2027, 1, 1),
                )
            )
            db.flush()

    return Make()


def test_available_units_cover_every_batch(db, make):
    product = make.product()
    make.batch(product, 0)
    make.batch(product, 800)
    make.batch(product, 300)

    assert ProcurementRepository(db).get_available_units(product.id) == 1100
    assert ProcurementRepository(db).get_available_units(uuid.uuid4()) == 0


def test_available_units_exclude_expired_batches(db, make):
    product = make.product()
    make.batch(product, 500, days_to_expiry=-1)
    assert ProcurementRepository(db).get_available_units(product.id) == 0

    # A batch is still usable on its expiry date.
    make.batch(product, 40, days_to_expiry=0)
    make.batch(product, 300)
    assert ProcurementRepository(db).get_available_units(product.id) == 340


def test_inventory_statistics_count_expired_stock_as_on_hand_only(db, make):
    before = InventoryRepository.get_inventory_statistics(db)
    product = make.product()
    make.batch(product, 500, days_to_expiry=-1)
    make.batch(product, 300)
    after = InventoryRepository.get_inventory_statistics(db)

    assert after["total_quantity"] - before["total_quantity"] == 800
    assert (
        after["total_available_quantity"] - before["total_available_quantity"]
        == 300
    )


def test_incoming_shipments_are_undelivered_inbound_for_the_product(db, make):
    product, other = make.product(), make.product()
    make.shipment(product, "INBOUND", "In Transit", 10)
    make.shipment(product, "INBOUND", "Delayed", 20)
    make.shipment(product, "INBOUND", "IN_TRANSIT", 40)
    make.shipment(product, "INBOUND", "Delivered", 1000)
    make.shipment(product, "OUTBOUND", "In Transit", 2000)
    make.shipment(other, "INBOUND", "In Transit", 4000)

    incoming = ProcurementRepository(db).get_incoming_shipments(product.id)

    assert sorted(item.quantity for item in incoming) == [10, 20, 40]
