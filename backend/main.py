import os
import time
import logging
from pathlib import Path
from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from sqlalchemy.exc import OperationalError
from pydantic import BaseModel
from typing import Any

from services.skaupat import get_skaupat_catalog

import models
from database import engine, SessionLocal
from services import openfoodfacts, ranking

logger = logging.getLogger("uvicorn")


def init_database(max_retries: int = 15, delay: float = 1.5):
    """Wait for database to finish starting up and initialize schema."""
    for attempt in range(1, max_retries + 1):
        try:
            models.Base.metadata.create_all(bind=engine)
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
    nutrition_facts: list[NutritionFactOut] = []
    metrics: dict[str, Any] = {}
    category_product_count: int = 0

    model_config = {"from_attributes": True}


def _build_product_response(product: models.Product, db: Session) -> ProductResponse:
    """Attach per-nutrient dense category ranks to a ProductResponse."""
    category_products = (
        db.query(models.Product)
        .filter(models.Product.category == product.category)
        .all()
    )
    metrics = ranking.get_product_nutrient_metrics(category_products, product.id)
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
    rank: int | None
    display_position: int
    primary_metric: str
    primary_direction: str
    primary_value: float | None
    metrics: dict[str, Any]


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "MVP4U Backend"}


@app.post("/products", response_model=ProductResponse)
def add_product(payload: ProductCreate, db: Session = Depends(get_db)):
    barcode = payload.barcode.strip()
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
        return _build_product_response(existing, db)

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
    return _build_product_response(product, db)


@app.get("/products/ranking", response_model=list[RankedItemOut])
def get_ranking(
    category: str | None = Query(None, description="Filter ranking by product category"),
    metric: str = Query("protein", description="Primary metric: protein, calories, fat, fibre, carbohydrates"),
    direction: str | None = Query(None, description="Direction: most or least (defaults per metric)"),
    db: Session = Depends(get_db),
):
    resolved_direction = direction or ranking.DEFAULT_DIRECTIONS.get(metric, "most")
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
    )

    results = []
    for item in ranked:
        results.append(
            RankedItemOut(
                id=item.id,
                barcode=item.barcode,
                name=item.name,
                brand=item.brand,
                category=item.category,
                image_url=item.image_url,
                score=item.primary_value if item.primary_value is not None else 0.0,
                rank=item.rank,
                display_position=item.display_position,
                primary_metric=item.primary_metric,
                primary_direction=item.primary_direction,
                primary_value=item.primary_value,
                metrics=item.metrics,
            )
        )

    return results


@app.get("/products/{barcode}", response_model=ProductResponse)
def get_product(barcode: str, db: Session = Depends(get_db)):
    product = db.query(models.Product).filter(models.Product.barcode == barcode.strip()).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found in local database.")
    return _build_product_response(product, db)


@app.get("/catalog/s-kaupat")
async def read_skaupat_catalog(refresh: bool = False):
    categories = await get_skaupat_catalog(force_refresh=refresh)
    return {"categories": categories}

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
