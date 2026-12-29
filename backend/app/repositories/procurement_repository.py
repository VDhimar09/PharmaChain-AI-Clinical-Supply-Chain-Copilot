from datetime import date

from sqlalchemy.orm import Session
from sqlalchemy import String
from sqlalchemy import cast
from sqlalchemy import func
from sqlalchemy import or_

from app.models.product import Product
from app.models.inventory import Inventory
from app.models.shipment import Shipment
from app.models.warehouse_zone import WarehouseZone


class ProcurementRepository:

    def __init__(self, db: Session):
        self.db = db

    def get_product(self, product_name: str):
        normalized_name = product_name.strip()

        return (
            self.db.query(Product)
            .filter(
                or_(
                    func.lower(Product.name) ==
                    normalized_name.lower(),
                    func.lower(Product.sku) ==
                    normalized_name.lower(),
                    cast(Product.id, String) ==
                    normalized_name
                )
            )
            .first()
        )

    def get_inventory(self, product_id: int):

        return (
            self.db.query(Inventory)
            .filter(
                Inventory.product_id == product_id
            )
            .order_by(Inventory.received_at.asc(), Inventory.id.asc())
            .first()
        )

    def get_available_units(self, product_id) -> int:
        """Available units across every unexpired batch of the product."""

        return (
            self.db.query(
                func.coalesce(func.sum(Inventory.available_quantity), 0)
            )
            .filter(
                Inventory.product_id == product_id,
                Inventory.expiry_date >= date.today(),
            )
            .scalar()
        )

    def get_zone(self, zone_id: int):

        return (
            self.db.query(WarehouseZone)
            .filter(
                WarehouseZone.id == zone_id
            )
            .first()
        )

    def get_compatible_zone(
        self,
        temperature_min: float,
        temperature_max: float
    ):

        return (
            self.db.query(WarehouseZone)
            .filter(
                WarehouseZone.temperature_min <=
                temperature_min,
                WarehouseZone.temperature_max >=
                temperature_max,
                WarehouseZone.capacity_units > 0
            )
            .order_by(
                WarehouseZone.occupied_units.asc()
            )
            .first()
        )

    def get_incoming_shipments(self, product_id):
        """Inbound shipments of this product that have not arrived yet.

        Direction lives in ``shipment_type``; ``status`` holds the transit
        state (e.g. "In Transit", "Delayed", "Delivered").
        """

        return (
            self.db.query(Shipment)
            .filter(
                Shipment.product_id == product_id,
                func.upper(Shipment.shipment_type) == "INBOUND",
                func.upper(Shipment.status).notin_(
                    ("DELIVERED", "CANCELLED")
                ),
            )
            .all()
        )
