import hmac
import logging
import os
import re
import time
from pathlib import Path
from fastapi import BackgroundTasks, FastAPI, Depends, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy import func
from sqlalchemy.orm import Session
from sqlalchemy.exc import OperationalError
from pydantic import BaseModel
from typing import Any

import models
from database import engine, SessionLocal, ensure_schema_columns
from services import catalog_sync, openfoodfacts, ranking
from services.providers.base import (
    CatalogNotFoundError,
    CatalogRateLimitError,
    PersistedQueryHashExpiredError,
)
from services.providers.skaupat import SKaupatProvider

_BARCODE_RE = re.compile(r"^\d{8,14}$")

logger = logging.getLogger("uvicorn")


def init_database(max_retries: int = 15, delay: float = 1.5):
    """Wait for database to finish starting up and initialize schema."""
    for attempt in range(1, max_retries + 1):
        try:
            models.Base.metadata.create_all(bind=engine)
            ensure_schema_columns(engine)
            logger.info("Database connection and tables initialized successfully.")
            return
        except OperationalError:
            if attempt == max_retries:
                logger.error("Failed to connect to database after %d attempts.", max_retries)
                raise
            logger.warning(
                "Database not ready yet (attempt %d/%d). Retrying in %.1fs...",
                attempt,
                max_retries,
                delay,
            )
            time.sleep(delay)


init_database()

app = FastAPI(
    title="MVP4U Backend",
    description="FastAPI service for barcode product scanning and dense nutritional ranking.",
    version="1.0.0",
)

# Allow client connections (including Expo on LAN/Tailscale or hosted frontends)
raw_origins = os.getenv("CORS_ALLOW_ORIGINS", "*").strip()
allow_origins = [o.strip() for o in raw_origins.split(",") if o.strip()] or ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials="*" not in allow_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# Pydantic Schemas
class ProductCreate(BaseModel):
    barcode: str
    category: str = "auto"
    directions: dict[str, str] | None = None


def _parse_directions_param(raw: str | None) -> dict[str, str]:
    """Parse comma-separated metric:direction query parameter safely."""
    if not raw:
        return {}
    parsed: dict[str, str] = {}
    for entry in raw.split(","):
        if ":" not in entry:
            continue
        metric, direction = entry.split(":", 1)
        metric_key = metric.strip().lower()
        dir_key = direction.strip().lower()
        if metric_key in ranking.SUPPORTED_METRICS and dir_key in ("most", "least"):
            parsed[metric_key] = dir_key
    return parsed


class NutritionFactOut(BaseModel):
    metric: str
    value: float | None
    unit: str
    quality_status: str
    quality_note: str | None = None

    model_config = {"from_attributes": True}


class ProductResponse(BaseModel):
    id: int
    barcode: str
    name: str | None
    brand: str | None
    category: str
    image_url: str | None
    score: float = 0.0
    price_eur: float | None = None
    price_per_100g: float | None = None
    comparison_unit: str | None = None
    source: str | None = None
    nutrition_facts: list[NutritionFactOut] = []
    metrics: dict[str, Any] = {}
    category_product_count: int = 0

    model_config = {"from_attributes": True}


def _build_product_response(
    product: models.Product,
    db: Session,
    metric_directions: dict[str, str] | None = None,
) -> ProductResponse:
    """Attach per-nutrient dense category ranks to a ProductResponse."""
    category_products = (
        db.query(models.Product)
        .filter(models.Product.category == product.category)
        .all()
    )
    metrics = ranking.get_product_nutrient_metrics(
        category_products,
        product.id,
        metric_directions=metric_directions,
    )
    base = ProductResponse.model_validate(product)
    base.metrics = metrics
    base.category_product_count = len(category_products)
    return base


class RankedItemOut(BaseModel):
    id: int
    barcode: str
    name: str | None
    brand: str | None
    category: str
    image_url: str | None
    score: float = 0.0
    price_eur: float | None = None
    price_per_100g: float | None = None
    comparison_unit: str | None = None
    source: str | None = None
    rank: int | None
    display_position: int
    primary_metric: str
    primary_direction: str
    primary_value: float | None
    metrics: dict[str, Any]


_skaupat_provider = SKaupatProvider()


def get_skaupat_provider() -> SKaupatProvider:
    return _skaupat_provider


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "MVP4U Backend"}


@app.post("/products", response_model=ProductResponse)
def add_product(payload: ProductCreate, db: Session = Depends(get_db)):
    barcode = payload.barcode.strip()
    if not _BARCODE_RE.match(barcode):
        raise HTTPException(
            status_code=400,
            detail="Barcode must be an 8- to 14-digit EAN/UPC number.",
        )
    requested_category = payload.category.strip().lower() if payload.category else "auto"

    # Return existing product only if it already has rich nutrition facts
    existing = db.query(models.Product).filter(models.Product.barcode == barcode).first()
    if existing and existing.name and existing.nutrition_facts and not existing.name.startswith("Scanned Product"):
        # Auto-update category if existing product was saved with legacy/default category
        if requested_category == "auto":
            inferred = openfoodfacts.infer_category(
                product_name=existing.name,
                name_variants=[existing.name, existing.brand],
            )
            # If still general, check Open Food Facts for taxonomy tags/PNNS
            if inferred == "general" and existing.category == "general":
                try:
                    off_prod = openfoodfacts.lookup_barcode(barcode)
                    if off_prod.detected_category != "general":
                        inferred = off_prod.detected_category
                except Exception:
                    pass

            if inferred != "general" and existing.category != inferred:
                existing.category = inferred
                db.commit()
                db.refresh(existing)
        elif requested_category not in ("auto", "general") and existing.category != requested_category:
            existing.category = requested_category
            db.commit()
            db.refresh(existing)
        return _build_product_response(existing, db, metric_directions=payload.directions)

    # Try S-Kaupat first for Finnish products (nutrition + EUR price), then fall back to Open Food Facts
    if requested_category in ("auto", "", "general"):
        try:
            sk_detail = get_skaupat_provider().fetch_product_detail(barcode)
            inferred_cat = openfoodfacts.infer_category(
                product_name=sk_detail.name,
                name_variants=[sk_detail.name, sk_detail.brand],
            )
            product = catalog_sync.upsert_catalog_product(
                db, sk_detail, app_category=inferred_cat
            )
            return _build_product_response(product, db, metric_directions=payload.directions)
        except (CatalogNotFoundError, CatalogRateLimitError, Exception):
            pass

    # Query Open Food Facts for real product identity and nutrients
    name = None
    brand = None
    image_url = None
    nutrient_facts = []
    detected_cat = "general"

    try:
        off_product = openfoodfacts.lookup_barcode(barcode)
        name = off_product.name or f"Product {barcode}"
        brand = off_product.brand
        image_url = off_product.image_url
        nutrient_facts = off_product.nutrients
        detected_cat = off_product.detected_category
    except (openfoodfacts.OpenFoodFactsNotFoundError, ValueError):
        name = f"Product {barcode}"
    except openfoodfacts.OpenFoodFactsRateLimitError:
        raise HTTPException(
            status_code=429,
            detail="Open Food Facts rate limit reached. Please try again shortly.",
        )
    except Exception as exc:
        name = f"Product {barcode}"

    # Determine final category: respect explicit manual selection, or use detected
    final_category = detected_cat if requested_category in ("auto", "", "general") else requested_category

    product = existing or models.Product(barcode=barcode, score=0.0)
    product.name = name
    product.brand = brand
    product.category = final_category
    product.image_url = image_url

    if not existing:
        db.add(product)
        db.flush()
    else:
        # Clear any stale facts before populating enriched facts
        db.query(models.NutritionFact).filter(models.NutritionFact.product_id == product.id).delete()

    for fact in nutrient_facts:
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

    db.commit()
    db.refresh(product)
    return _build_product_response(product, db, metric_directions=payload.directions)


@app.get("/products/ranking", response_model=list[RankedItemOut])
def get_ranking(
    category: str | None = Query(None, description="Filter ranking by product category"),
    metric: str = Query("protein", description="Primary metric: protein, calories, fat, fibre, carbohydrates, price"),
    direction: str | None = Query(None, description="Direction: most or least (defaults per metric)"),
    directions: str | None = Query(None, description="Optional per-metric directions (e.g. protein:most,calories:least)"),
    db: Session = Depends(get_db),
):
    effective_directions = ranking.resolve_metric_directions(_parse_directions_param(directions))
    resolved_direction = direction or effective_directions.get(metric, "most")
    query = db.query(models.Product)
    if category and category.strip().lower() not in ("all", ""):
        query = query.filter(models.Product.category == category.strip().lower())

    products = query.all()
    if not products:
        return []

    ranked = ranking.calculate_rankings(
        products=products,
        primary_metric=metric,
        primary_direction=resolved_direction,
        metric_directions=effective_directions,
    )

    product_by_id = {p.id: p for p in products}
    results = []
    for item in ranked:
        src_prod = product_by_id.get(item.id)
        results.append(
            RankedItemOut(
                id=item.id,
                barcode=item.barcode,
                name=item.name,
                brand=item.brand,
                category=item.category,
                image_url=item.image_url,
                score=item.primary_value if item.primary_value is not None else 0.0,
                price_eur=src_prod.price_eur if src_prod else None,
                price_per_100g=src_prod.price_per_100g if src_prod else None,
                comparison_unit=src_prod.comparison_unit if src_prod else None,
                source=src_prod.source if src_prod else None,
                rank=item.rank,
                display_position=item.display_position,
                primary_metric=item.primary_metric,
                primary_direction=item.primary_direction,
                primary_value=item.primary_value,
                metrics=item.metrics,
            )
        )

    return results


@app.get("/catalog/categories")
def list_catalog_categories(db: Session = Depends(get_db)):
    states = {
        s.app_category: s
        for s in db.query(models.CatalogSyncState).all()
    }
    counts_by_category = dict(
        db.query(models.Product.category, func.count(models.Product.id))
        .group_by(models.Product.category)
        .all()
    )
    now = catalog_sync._utcnow()
    categories = []
    for key, slug in catalog_sync.CATEGORY_SLUGS.items():
        state = states.get(key)
        is_stale = (
            state is None
            or state.last_synced_at is None
            or (now - state.last_synced_at) >= catalog_sync.CATEGORY_TTL
        )
        categories.append(
            {
                "key": key,
                "slug": slug,
                "product_count": int(counts_by_category.get(key, 0)),
                "total_remote_items": int(state.total_remote_items or 0) if state else 0,
                "is_stale": is_stale,
                "last_synced_at": state.last_synced_at.isoformat() if state and state.last_synced_at else None,
                "cooldown_until": state.cooldown_until.isoformat() if state and state.cooldown_until else None,
            }
        )
    return {"categories": categories}


def _run_background_nutrition(app_category: str, limit: int) -> None:
    db = SessionLocal()
    try:
        catalog_sync.sync_missing_nutrition(
            db=db,
            app_category=app_category,
            provider=get_skaupat_provider(),
            limit=limit,
        )
    finally:
        db.close()


@app.post("/catalog/sync")
def trigger_catalog_sync(
    background_tasks: BackgroundTasks,
    category: str = Query(..., description="App category key (e.g. cheese, dairy, meat)"),
    offset: int = Query(0, ge=0),
    limit: int = Query(24, ge=1, le=50),
    force: bool = Query(False),
    fetch_nutrition: bool = Query(True),
    background_nutrition: bool = Query(False),
    x_sync_token: str | None = Header(default=None, alias="X-Sync-Token"),
    db: Session = Depends(get_db),
):
    expected_token = os.getenv("CATALOG_SYNC_TOKEN", "").strip()
    if expected_token and not hmac.compare_digest(x_sync_token or "", expected_token):
        raise HTTPException(status_code=401, detail="Invalid or missing X-Sync-Token.")

    try:
        res = catalog_sync.sync_category(
            db=db,
            app_category=category,
            provider=get_skaupat_provider(),
            offset=offset,
            limit=limit,
            force=force,
            fetch_nutrition=False if background_nutrition else fetch_nutrition,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except PersistedQueryHashExpiredError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    if res.status == "cooldown":
        raise HTTPException(status_code=429, detail=res.message)

    if background_nutrition and fetch_nutrition:
        background_tasks.add_task(_run_background_nutrition, category, limit)

    return {
        "app_category": res.app_category,
        "category_slug": res.category_slug,
        "status": res.status,
        "synced_items": res.synced_items,
        "nutrition_fetched": res.nutrition_fetched,
        "total_remote_items": res.total_remote_items,
        "message": res.message,
    }


@app.get("/products/{barcode}", response_model=ProductResponse)
def get_product(
    barcode: str,
    directions: str | None = Query(None, description="Optional per-metric directions (e.g. protein:most,calories:least)"),
    db: Session = Depends(get_db),
):
    product = db.query(models.Product).filter(models.Product.barcode == barcode.strip()).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found in local database.")
    return _build_product_response(
        product,
        db,
        metric_directions=_parse_directions_param(directions),
    )


def mount_static_web(application: FastAPI, web_dir: Path | None = None) -> bool:
    """Serve exported Expo Web assets on '/' when available (single-port mode)."""
    env_dir = os.getenv("STATIC_WEB_DIR")
    target_dir = (
        web_dir
        if web_dir is not None
        else (Path(env_dir) if env_dir else Path(__file__).resolve().parent.parent / "frontend" / "dist")
    ).resolve()
    index_file = target_dir / "index.html"
    if not index_file.is_file():
        return False

    @application.get("/", include_in_schema=False)
    def serve_web_root():
        return FileResponse(index_file)

    @application.get("/{full_path:path}", include_in_schema=False)
    def serve_web_spa(full_path: str):
        candidate = (target_dir / full_path).resolve()
        if candidate.is_relative_to(target_dir) and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(index_file)

    return True


mount_static_web(app)
