from dataclasses import dataclass, field
from typing import Protocol

from services.openfoodfacts import ParsedNutrient


class CatalogRateLimitError(Exception):
    """Raised when an upstream catalog API returns HTTP 429 or 403."""


class CatalogNotFoundError(Exception):
    """Raised when a requested product or category is not found upstream."""


class PersistedQueryHashExpiredError(Exception):
    """Raised when an Apollo persisted query hash is no longer recognized."""


@dataclass
class CatalogProductSummary:
    barcode: str
    name: str
    brand: str | None = None
    category: str = "general"
    package_size_g: float | None = None
    price_eur: float | None = None
    comparison_price_eur: float | None = None
    comparison_unit: str | None = None
    price_per_100g: float | None = None
    image_url: str | None = None
    source: str = "s-kaupat"
    source_url: str | None = None
    store_id: str | None = None


@dataclass
class CatalogProductDetail(CatalogProductSummary):
    nutrients: list[ParsedNutrient] = field(default_factory=list)


class CatalogProvider(Protocol):
    """Abstraction for grocery catalog providers (unofficial or official APIs)."""

    source_name: str

    def fetch_category_products(
        self,
        slug: str,
        store_id: str | None = None,
        offset: int = 0,
        limit: int = 24,
    ) -> tuple[int, list[CatalogProductSummary]]:
        """Return (total_remote_count, summaries) for a category slug."""

    def fetch_product_detail(
        self,
        ean: str,
        store_id: str | None = None,
    ) -> CatalogProductDetail:
        """Return full product details including normalized per-100g nutrients."""
