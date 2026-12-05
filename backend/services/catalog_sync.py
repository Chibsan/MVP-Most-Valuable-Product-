import argparse
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import threading
from sqlalchemy.orm import Session

import models
from database import SessionLocal, ensure_schema_columns
from services.providers.base import (
    CatalogProductDetail,
    CatalogProductSummary,
    CatalogProvider,
    CatalogRateLimitError,
)
from services.providers.skaupat import SKaupatProvider

CATEGORY_SLUGS: dict[str, str] = {
    "cheese": "juustot-tofut-ja-kasvipohjaiset/pala-ja-viipalejuustot",
    "meat": "liha-ja-kasviproteiinit",
    "fish": "kala-ja-merenelavat",
    "dairy": "maito-munat-ja-rasvat",
    "bakery": "leivat-ja-leivonnaiset",
    "produce": "hedelmat-ja-vihannekset",
    "plant_based": "kasvipohjaiset-tuotteet",
    "pasta_rice": "pastat-riisit-ja-nuudelit",
    "pantry": "kuivatuotteet-ja-leivonta",
    "canned": "hillot-ja-sailykkeet",
    "oils_sauces": "oljyt-maustaminen-ja-kastikkeet",
    "world_food": "texmex-ja-maailman-makuja",
    "ready_meals": "valmisruoka",
    "frozen": "pakasteet",
    "snacks": "snacksit",
    "sweets": "karkit-suklaat-ja-keksit",
    "drinks": "alkoholi-ja-virvoitusjuomat",
    "coffee_tea": "kahvit-teet-ja-mehut",
    "sports": "urheiluravinteet-terveys-ja-itsehoito",
}

CATEGORY_TTL = timedelta(hours=24)
NUTRITION_TTL = timedelta(days=30)
COOLDOWN_DURATION = timedelta(minutes=15)

_slug_locks_guard = threading.Lock()
_slug_locks: dict[str, threading.Lock] = {}


def _get_slug_lock(slug: str) -> threading.Lock:
    with _slug_locks_guard:
        if slug not in _slug_locks:
            _slug_locks[slug] = threading.Lock()
        return _slug_locks[slug]


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


@dataclass
class SyncResult:
    app_category: str
    category_slug: str
    status: str  # "synced", "cached", "cooldown"
    synced_items: int
    nutrition_fetched: int
    total_remote_items: int
    message: str


def upsert_catalog_product(
    db: Session,
    item: CatalogProductSummary | CatalogProductDetail,
    app_category: str | None = None,
) -> models.Product:
    """Insert or update a Product (and NutritionFacts if detail) without duplicating barcodes."""
    now = _utcnow()
    product = db.query(models.Product).filter(models.Product.barcode == item.barcode).first()
    if product is None:
        product = models.Product(barcode=item.barcode, score=0.0)
        db.add(product)

    product.name = item.name
    if item.brand:
        product.brand = item.brand
    if app_category and app_category != "general":
        product.category = app_category
    elif not product.category or product.category == "general":
        product.category = item.category or "general"
    if item.package_size_g is not None:
        product.package_size_g = item.package_size_g
    if item.image_url:
        product.image_url = item.image_url

    product.source = item.source
    product.source_url = item.source_url
    product.store_id = item.store_id
    if item.price_eur is not None:
        product.price_eur = item.price_eur
        product.comparison_price_eur = item.comparison_price_eur
        product.comparison_unit = item.comparison_unit
        product.price_per_100g = item.price_per_100g
        product.price_observed_at = now

    db.flush()

    if isinstance(item, CatalogProductDetail) and item.nutrients:
        db.query(models.NutritionFact).filter(
            models.NutritionFact.product_id == product.id
        ).delete()
        for fact in item.nutrients:
            db.add(
                models.NutritionFact(
                    product_id=product.id,
                    metric=fact.metric,
                    value=fact.value,
                    unit=fact.unit,
                    quality_status=fact.quality_status,
                    quality_note=fact.quality_note,
                )
            )
        product.nutrition_synced_at = now

    db.commit()
    db.refresh(product)
    return product


def sync_category(
    db: Session,
    app_category: str,
    provider: CatalogProvider | None = None,
    offset: int = 0,
    limit: int = 24,
    force: bool = False,
    fetch_nutrition: bool = True,
    store_id: str | None = None,
) -> SyncResult:
    """Sync a curated category into the local DB respecting TTLs, single-flight locks, and cooldowns."""
    cat_key = app_category.strip().lower()
    if cat_key not in CATEGORY_SLUGS:
        raise ValueError(f"Unsupported catalog category: {app_category}")

    slug = CATEGORY_SLUGS[cat_key]
    active_provider = provider or SKaupatProvider()
    lock = _get_slug_lock(slug)

    with lock:
        now = _utcnow()
        state = (
            db.query(models.CatalogSyncState)
            .filter(models.CatalogSyncState.category_slug == slug)
            .first()
        )
        if state and state.cooldown_until and state.cooldown_until > now:
            return SyncResult(
                app_category=cat_key,
                category_slug=slug,
                status="cooldown",
                synced_items=0,
                nutrition_fetched=0,
                total_remote_items=state.total_remote_items or 0,
                message=f"Rate-limit cooldown active until {state.cooldown_until.isoformat()}.",
            )

        if (
            offset == 0
            and not force
            and state
            and state.last_synced_at
            and (now - state.last_synced_at) < CATEGORY_TTL
        ):
            return SyncResult(
                app_category=cat_key,
                category_slug=slug,
                status="cached",
                synced_items=0,
                nutrition_fetched=0,
                total_remote_items=state.total_remote_items or 0,
                message="Category cache is still fresh (<24h); skipped upstream fetch.",
            )

        if state is None:
            state = models.CatalogSyncState(
                category_slug=slug,
                app_category=cat_key,
                store_id=store_id or getattr(active_provider, "default_store_id", "default"),
            )
            db.add(state)
            db.flush()

        try:
            total, summaries = active_provider.fetch_category_products(
                slug=slug,
                store_id=store_id,
                offset=offset,
                limit=limit,
                app_category=cat_key,
            )
        except CatalogRateLimitError as exc:
            state.cooldown_until = now + COOLDOWN_DURATION
            state.last_error = str(exc)
            db.commit()
            return SyncResult(
                app_category=cat_key,
                category_slug=slug,
                status="cooldown",
                synced_items=0,
                nutrition_fetched=0,
                total_remote_items=state.total_remote_items or 0,
                message=str(exc),
            )

        synced_count = 0
        nutrition_count = 0
        for summary in summaries:
            existing = (
                db.query(models.Product)
                .filter(models.Product.barcode == summary.barcode)
                .first()
            )
            needs_nutrition = fetch_nutrition and (
                existing is None
                or not existing.nutrition_facts
                or existing.nutrition_synced_at is None
                or (now - existing.nutrition_synced_at) >= NUTRITION_TTL
            )

            item_to_save: CatalogProductSummary | CatalogProductDetail = summary
            if needs_nutrition:
                try:
                    detail = active_provider.fetch_product_detail(
                        summary.barcode,
                        store_id=store_id,
                        app_category=cat_key,
                    )
                    item_to_save = detail
                    nutrition_count += 1
                except CatalogRateLimitError as exc:
                    state.cooldown_until = now + COOLDOWN_DURATION
                    state.last_error = str(exc)
                    db.commit()
                    break
                except Exception:
                    pass

            upsert_catalog_product(db, item_to_save, app_category=cat_key)
            synced_count += 1

        if (offset == 0 or state.last_synced_at is None) and (synced_count > 0 or total == 0):
            state.last_synced_at = _utcnow()
        state.total_remote_items = total
        state.synced_items = synced_count
        state.cooldown_until = None
        state.last_error = None
        db.commit()

        return SyncResult(
            app_category=cat_key,
            category_slug=slug,
            status="synced",
            synced_items=synced_count,
            nutrition_fetched=nutrition_count,
            total_remote_items=total,
            message=f"Synced {synced_count} items ({nutrition_count} nutrition lookups).",
        )


def sync_missing_nutrition(
    db: Session,
    app_category: str,
    provider: CatalogProvider | None = None,
    limit: int = 24,
    store_id: str | None = None,
) -> int:
    """Backfill nutrition details for cached products missing fresh nutrition facts."""
    cat_key = app_category.strip().lower()
    if cat_key not in CATEGORY_SLUGS:
        return 0

    slug = CATEGORY_SLUGS[cat_key]
    active_provider = provider or SKaupatProvider()
    lock = _get_slug_lock(slug)

    with lock:
        now = _utcnow()
        state = (
            db.query(models.CatalogSyncState)
            .filter(models.CatalogSyncState.category_slug == slug)
            .first()
        )
        if state and state.cooldown_until and state.cooldown_until > now:
            return 0

        cutoff = now - NUTRITION_TTL
        candidates = (
            db.query(models.Product)
            .filter(
                models.Product.category == cat_key,
                (models.Product.nutrition_synced_at.is_(None))
                | (models.Product.nutrition_synced_at < cutoff),
            )
            .order_by(models.Product.id.asc())
            .limit(limit)
            .all()
        )

        fetched = 0
        for prod in candidates:
            try:
                detail = active_provider.fetch_product_detail(
                    prod.barcode,
                    store_id=store_id,
                    app_category=cat_key,
                )
                upsert_catalog_product(db, detail, app_category=cat_key)
                fetched += 1
            except CatalogRateLimitError as exc:
                if state is not None:
                    state.cooldown_until = _utcnow() + COOLDOWN_DURATION
                    state.last_error = str(exc)
                    db.commit()
                break
            except Exception:
                continue

        return fetched


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Finnish grocery catalog into local DB.")
    parser.add_argument("--category", choices=sorted(CATEGORY_SLUGS.keys()))
    parser.add_argument("--all", action="store_true", help="Sync all configured food categories.")
    parser.add_argument("--limit", type=int, default=24)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--no-nutrition", action="store_true")
    args = parser.parse_args()

    if not args.all and not args.category:
        parser.error("Provide --category <name> or --all.")

    from database import engine

    models.Base.metadata.create_all(bind=engine)
    ensure_schema_columns(engine)

    targets = list(CATEGORY_SLUGS.keys()) if args.all else [args.category]
    db = SessionLocal()
    try:
        for cat in targets:
            res = sync_category(
                db=db,
                app_category=cat,
                limit=args.limit,
                force=args.force,
                fetch_nutrition=not args.no_nutrition,
            )
            print(f"[{res.status.upper()}] {res.app_category}: {res.message}")
            if res.status == "cooldown":
                break
    finally:
        db.close()


if __name__ == "__main__":
    main()
