from decimal import Decimal, InvalidOperation
import json
import os
import random
import re
import threading
import time
from typing import Any

import httpx

from services.openfoodfacts import ParsedNutrient
from services.providers.base import (
    CatalogNotFoundError,
    CatalogProductDetail,
    CatalogProductSummary,
    CatalogRateLimitError,
    PersistedQueryHashExpiredError,
)

SKAUPAT_API_URL = os.getenv("SKAUPAT_API_URL", "https://api.s-kaupat.fi/")
SKAUPAT_DEFAULT_STORE_ID = os.getenv("SKAUPAT_STORE_ID", "513971200")

DEFAULT_HASH_FILTERED_PRODUCTS = (
    "85a4eed2f0a1e3269ac49b94276ca952922568369d85ddd5dcee34481e4c0f91"
)
DEFAULT_HASH_PRODUCT_INFO = (
    "31db6e38612818cf890c131f521eeeb6a7f2d7b4843c2791ce28b9d22f584891"
)

_PACKAGE_SIZE_RE = re.compile(
    r"(?:^|\s|e)(\d+(?:[.,]\d+)?)\s*(kg|g|l|ml)\b",
    re.IGNORECASE,
)
_KCAL_RE = re.compile(r"([\d\s.,]+)\s*kcal\b", re.IGNORECASE)
_GRAM_RE = re.compile(r"(<\s*)?([\d\s.,]+)\s*g\b", re.IGNORECASE)

_FINNISH_NUTRIENT_MAP = {
    "energia": ("calories", "kcal"),
    "proteiinia": ("protein", "g"),
    "proteiini": ("protein", "g"),
    "hiilihydraattia": ("carbohydrates", "g"),
    "hiilihydraatit": ("carbohydrates", "g"),
    "rasvaa": ("fat", "g"),
    "rasva": ("fat", "g"),
    "ravintokuitua": ("fibre", "g"),
    "ravintokuitu": ("fibre", "g"),
    "kuitua": ("fibre", "g"),
}


def _to_decimal(val: Any) -> Decimal | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        cleaned = str(val).replace("\xa0", "").replace(" ", "").replace(",", ".").strip()
        if not cleaned:
            return None
        d = Decimal(cleaned)
        if not d.is_finite():
            return None
        return d
    except (InvalidOperation, ValueError):
        return None


def parse_package_size_g(
    consumer_size: Any = None,
    consumer_unit: str | None = None,
    name: str | None = None,
) -> float | None:
    """Extract package size in grams/ml from structured fields or product name."""
    size_dec = _to_decimal(consumer_size)
    if size_dec is not None and size_dec > 0:
        unit = (consumer_unit or "").strip().lower()
        if unit in ("kg", "l", "ltr", "kgm"):
            return float(size_dec * Decimal(1000))
        if unit in ("g", "grm", "ml", "mlt"):
            return float(size_dec)

    if name:
        match = _PACKAGE_SIZE_RE.search(name)
        if match:
            qty = _to_decimal(match.group(1))
            unit = match.group(2).lower()
            if qty is not None and qty > 0:
                multiplier = Decimal(1000) if unit in ("kg", "l") else Decimal(1)
                return float(qty * multiplier)
    return None


def compute_price_per_100g(
    price_eur: Any,
    comparison_price_eur: Any = None,
    comparison_unit: str | None = None,
    package_size_g: float | None = None,
) -> float | None:
    """Calculate unrounded EUR per 100g (or 100ml) using Decimal precision."""
    comp = _to_decimal(comparison_price_eur)
    unit = (comparison_unit or "").strip().upper()
    if comp is not None and comp >= 0 and unit in ("KGM", "KG", "LTR", "L"):
        return float(comp / Decimal(10))

    price = _to_decimal(price_eur)
    size = _to_decimal(package_size_g)
    if price is not None and price >= 0 and size is not None and size > 0:
        return float(price * Decimal(100) / size)
    return None


def resolve_image_url(url_template: str | None) -> str | None:
    if not url_template:
        return None
    return (
        url_template.replace("{MODIFIERS}", "w384_q75")
        .replace("{EXTENSION}", "jpg")
    )


def parse_finnish_nutrients(nutrient_groups: list[dict[str, Any]] | None) -> list[ParsedNutrient]:
    """Parse S-Kaupat Finnish per-100g nutrition rows into ParsedNutrient items."""
    if not nutrient_groups:
        return []

    selected_group = None
    for group in nutrient_groups:
        ref = str(group.get("referenceQuantity") or "").strip().lower()
        if ref.startswith("100"):
            selected_group = group
            break
    if selected_group is None:
        selected_group = nutrient_groups[0]

    parsed_by_metric: dict[str, ParsedNutrient] = {}
    for row in selected_group.get("nutrients") or []:
        raw_name = str(row.get("name") or "").strip().lower()
        if raw_name not in _FINNISH_NUTRIENT_MAP:
            continue

        metric, unit = _FINNISH_NUTRIENT_MAP[raw_name]
        raw_val = str(row.get("value") or "").replace("\xa0", " ").strip()
        if not raw_val:
            parsed_by_metric[metric] = ParsedNutrient(
                metric=metric,
                value=None,
                unit=unit,
                quality_status="missing",
                quality_note="No value supplied by S-Kaupat.",
            )
            continue

        if metric == "calories":
            match = _KCAL_RE.search(raw_val)
            num = _to_decimal(match.group(1)) if match else None
            if num is not None and num >= 0:
                parsed_by_metric[metric] = ParsedNutrient(
                    metric="calories",
                    value=float(num),
                    unit="kcal",
                    quality_status="reliable",
                )
            else:
                parsed_by_metric[metric] = ParsedNutrient(
                    metric="calories",
                    value=None,
                    unit="kcal",
                    quality_status="invalid",
                    quality_note=f"Unparseable energy value: {raw_val}",
                )
            continue

        match = _GRAM_RE.search(raw_val)
        if not match:
            parsed_by_metric[metric] = ParsedNutrient(
                metric=metric,
                value=None,
                unit=unit,
                quality_status="invalid",
                quality_note=f"Unparseable nutrient value: {raw_val}",
            )
            continue

        is_less_than = bool(match.group(1))
        num = _to_decimal(match.group(2))
        if num is None or num < 0:
            parsed_by_metric[metric] = ParsedNutrient(
                metric=metric,
                value=None,
                unit=unit,
                quality_status="invalid",
                quality_note=f"Invalid numeric value: {raw_val}",
            )
        elif is_less_than:
            parsed_by_metric[metric] = ParsedNutrient(
                metric=metric,
                value=None,
                unit=unit,
                quality_status="unreliable",
                quality_note=f"Reported as trace/less-than ({raw_val}).",
            )
        else:
            parsed_by_metric[metric] = ParsedNutrient(
                metric=metric,
                value=float(num),
                unit=unit,
                quality_status="reliable",
            )

    return list(parsed_by_metric.values())


class SKaupatProvider:
    """Polite, rate-limited Apollo persisted-query client for S-Kaupat."""

    source_name = "s-kaupat"

    def __init__(
        self,
        api_url: str = SKAUPAT_API_URL,
        store_id: str = SKAUPAT_DEFAULT_STORE_ID,
        min_interval_s: float = 1.0,
        jitter_range_s: tuple[float, float] = (0.3, 0.7),
        timeout_s: float = 10.0,
    ):
        self.api_url = api_url
        self.default_store_id = store_id
        self.min_interval_s = min_interval_s
        self.jitter_range_s = jitter_range_s
        self.timeout_s = timeout_s
        self._rate_lock = threading.Lock()
        self._last_request_ts = 0.0
        self._client = httpx.Client(timeout=timeout_s)

    def _wait_for_rate_limit(self) -> None:
        if self.min_interval_s <= 0:
            return
        with self._rate_lock:
            now = time.monotonic()
            jitter = random.uniform(*self.jitter_range_s) if self.jitter_range_s[1] > 0 else 0.0
            required_wait = (self._last_request_ts + self.min_interval_s + jitter) - now
            if required_wait > 0:
                time.sleep(required_wait)
            self._last_request_ts = time.monotonic()

    def _execute_persisted_query(
        self,
        operation_name: str,
        variables: dict[str, Any],
        sha256_hash: str,
    ) -> dict[str, Any]:
        self._wait_for_rate_limit()
        extensions = {
            "clientLibrary": {"name": "@apollo/client", "version": "4.3.8"},
            "persistedQuery": {"version": 1, "sha256Hash": sha256_hash},
        }
        params = {
            "operationName": operation_name,
            "variables": json.dumps(variables, separators=(",", ":")),
            "extensions": json.dumps(extensions, separators=(",", ":")),
        }
        headers = {
            "accept": "application/graphql-response+json,application/json;q=0.9",
            "accept-language": "fi",
            "x-client-name": "skaupat-web",
        }
        response = self._client.get(
            self.api_url,
            params=params,
            headers=headers,
        )
        if response.status_code in (429, 403):
            raise CatalogRateLimitError(
                f"S-Kaupat returned HTTP {response.status_code} for {operation_name}."
            )
        if response.status_code == 404:
            raise CatalogNotFoundError(f"S-Kaupat returned HTTP 404 for {operation_name}.")
        response.raise_for_status()

        payload = response.json()
        errors = payload.get("errors") or []
        for err in errors:
            msg = str(err.get("message") or "")
            code = str((err.get("extensions") or {}).get("code") or "")
            if "PersistedQueryNotFound" in msg or code == "PERSISTED_QUERY_NOT_FOUND":
                raise PersistedQueryHashExpiredError(
                    f"Apollo persisted query hash expired for {operation_name}."
                )
        return payload

    def _parse_summary(
        self,
        item: dict[str, Any],
        store_id: str,
        category: str = "general",
    ) -> CatalogProductSummary | None:
        ean = str(item.get("ean") or item.get("id") or "").strip()
        name = str(item.get("name") or "").strip()
        if not ean or not name:
            return None

        pricing = item.get("pricing") or {}
        price_eur = pricing.get("currentPrice") if pricing.get("currentPrice") is not None else item.get("price")
        comp_price = item.get("comparisonPrice")
        comp_unit = pricing.get("comparisonUnit") or item.get("comparisonUnit")

        package_size_g = parse_package_size_g(
            consumer_size=item.get("consumerPackageSize"),
            consumer_unit=item.get("consumerPackageUnit"),
            name=name,
        )
        unit_price = compute_price_per_100g(
            price_eur=price_eur,
            comparison_price_eur=comp_price,
            comparison_unit=comp_unit,
            package_size_g=package_size_g,
        )

        main_img = (
            ((item.get("productDetails") or {}).get("productImages") or {}).get("mainImage")
            or {}
        )
        image_url = resolve_image_url(main_img.get("urlTemplate"))

        return CatalogProductSummary(
            barcode=ean,
            name=name,
            brand=item.get("brandName") or None,
            category=category,
            package_size_g=package_size_g,
            price_eur=float(price_eur) if price_eur is not None else None,
            comparison_price_eur=float(comp_price) if comp_price is not None else None,
            comparison_unit=str(comp_unit) if comp_unit else None,
            price_per_100g=unit_price,
            image_url=image_url,
            source=self.source_name,
            source_url=f"https://www.s-kaupat.fi/tuote/{ean}",
            store_id=store_id,
        )

    def fetch_category_products(
        self,
        slug: str,
        store_id: str | None = None,
        offset: int = 0,
        limit: int = 24,
        app_category: str = "general",
    ) -> tuple[int, list[CatalogProductSummary]]:
        resolved_store = store_id or self.default_store_id
        hash_val = os.getenv(
            "SKAUPAT_HASH_FILTERED_PRODUCTS", DEFAULT_HASH_FILTERED_PRODUCTS
        )
        variables = {
            "facets": [],
            "fetchSponsoredContent": False,
            "from": offset,
            "limit": limit,
            "queryString": "",
            "slug": slug,
            "storeId": resolved_store,
            "useRandomId": False,
        }
        payload = self._execute_persisted_query(
            "RemoteFilteredProducts", variables, hash_val
        )
        products_node = (
            (payload.get("data") or {}).get("store") or {}
        ).get("products") or {}
        total = int(products_node.get("total") or 0)
        raw_items = products_node.get("productListItems") or []

        summaries: list[CatalogProductSummary] = []
        for raw in raw_items:
            product_node = raw.get("product") if isinstance(raw.get("product"), dict) else raw
            parsed = self._parse_summary(product_node, resolved_store, category=app_category)
            if parsed is not None:
                summaries.append(parsed)
        return total, summaries

    def fetch_product_detail(
        self,
        ean: str,
        store_id: str | None = None,
        app_category: str = "general",
    ) -> CatalogProductDetail:
        resolved_store = store_id or self.default_store_id
        hash_val = os.getenv("SKAUPAT_HASH_PRODUCT_INFO", DEFAULT_HASH_PRODUCT_INFO)
        variables = {"ean": ean.strip(), "storeId": resolved_store}
        payload = self._execute_persisted_query(
            "RemoteProductPageProductInfo", variables, hash_val
        )
        prod = (payload.get("data") or {}).get("product")
        if not prod:
            raise CatalogNotFoundError(f"Product {ean} not found on S-Kaupat.")

        summary = self._parse_summary(prod, resolved_store, category=app_category)
        if summary is None:
            raise CatalogNotFoundError(f"Incomplete S-Kaupat product payload for {ean}.")

        nutrient_groups = (prod.get("productDetails") or {}).get("nutrients") or []
        nutrients = parse_finnish_nutrients(nutrient_groups)

        return CatalogProductDetail(
            barcode=summary.barcode,
            name=summary.name,
            brand=summary.brand,
            category=summary.category,
            package_size_g=summary.package_size_g,
            price_eur=summary.price_eur,
            comparison_price_eur=summary.comparison_price_eur,
            comparison_unit=summary.comparison_unit,
            price_per_100g=summary.price_per_100g,
            image_url=summary.image_url,
            source=summary.source,
            source_url=summary.source_url,
            store_id=summary.store_id,
            nutrients=nutrients,
        )
