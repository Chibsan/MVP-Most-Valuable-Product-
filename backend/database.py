import os
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker

# Use PostgreSQL if DATABASE_URL is configured (e.g. in Docker/Podman or cloud hosts),
# otherwise fall back to local SQLite for lightweight local runs and tests.
SQLALCHEMY_DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "sqlite:///./mvp4u.db"
)
if SQLALCHEMY_DATABASE_URL.startswith("postgres://"):
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace("postgres://", "postgresql://", 1)

connect_args = (
    {"check_same_thread": False}
    if SQLALCHEMY_DATABASE_URL.startswith("sqlite")
    else {}
)

engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

_PRODUCT_MIGRATION_COLUMNS = {
    "source": "VARCHAR DEFAULT 'openfoodfacts'",
    "source_url": "VARCHAR",
    "store_id": "VARCHAR",
    "price_eur": "FLOAT",
    "comparison_price_eur": "FLOAT",
    "comparison_unit": "VARCHAR",
    "price_per_100g": "FLOAT",
    "price_observed_at": "DATETIME",
    "nutrition_synced_at": "DATETIME",
}


def ensure_schema_columns(target_engine=engine) -> None:
    """Safely add newly introduced nullable columns on existing local SQLite/PG tables."""
    inspector = inspect(target_engine)
    if "products" not in inspector.get_table_names():
        return
    existing = {col["name"] for col in inspector.get_columns("products")}
    with target_engine.begin() as conn:
        for col_name, col_type in _PRODUCT_MIGRATION_COLUMNS.items():
            if col_name not in existing:
                conn.execute(text(f"ALTER TABLE products ADD COLUMN {col_name} {col_type}"))
