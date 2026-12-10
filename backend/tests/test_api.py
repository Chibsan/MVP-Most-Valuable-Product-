from pathlib import Path
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from main import mount_static_web
from services.openfoodfacts import OpenFoodFactsProduct, ParsedNutrient
from services.providers.base import (
    CatalogNotFoundError,
    CatalogProductDetail,
    CatalogProductSummary,
    PersistedQueryHashExpiredError,
)


def test_health_check(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_post_product_and_ranking_flow(client):
    mock_off_product = OpenFoodFactsProduct(
        barcode="7340191149779",
        name="Coop Mozzarella Juustoraaste",
        brand="Coop",
        image_url="https://images.example/coop.jpg",
        package_size_g=150.0,
        nutrients=[
            ParsedNutrient("protein", 21.0, "g", "reliable"),
            ParsedNutrient("calories", 298.0, "kcal", "reliable"),
            ParsedNutrient("carbohydrates", 1.5, "g", "reliable"),
            ParsedNutrient("fat", 23.0, "g", "reliable"),
            ParsedNutrient("fibre", 0.0, "g", "reliable"),
        ],
    )

    with patch("services.openfoodfacts.lookup_barcode", return_value=mock_off_product):
        # 1. Post new product
        post_res = client.post("/products", json={"barcode": "7340191149779", "category": "cheese"})
        assert post_res.status_code == 200
        data = post_res.json()
        assert data["barcode"] == "7340191149779"
        assert data["name"] == "Coop Mozzarella Juustoraaste"
        assert data["brand"] == "Coop"
        assert len(data["nutrition_facts"]) == 5

    # 2. Post same barcode again: should return cached product without calling Open Food Facts
    with patch("services.openfoodfacts.lookup_barcode") as mock_lookup:
        cached_res = client.post("/products", json={"barcode": "7340191149779", "category": "cheese"})
        assert cached_res.status_code == 200
        assert mock_lookup.call_count == 0

    # 3. Add second product with higher protein
    mock_valio = OpenFoodFactsProduct(
        barcode="6408430341917",
        name="Valio Hyvä Suomalainen Arki",
        brand="Valio",
        image_url=None,
        package_size_g=170.0,
        nutrients=[
            ParsedNutrient("protein", 26.0, "g", "reliable"),
            ParsedNutrient("calories", 330.0, "kcal", "reliable"),
            ParsedNutrient("fat", 24.0, "g", "reliable"),
        ],
    )

    with patch("services.openfoodfacts.lookup_barcode", return_value=mock_valio):
        client.post("/products", json={"barcode": "6408430341917", "category": "cheese"})

    # 4. Check ranking by protein (default: most protein)
    rank_res = client.get("/products/ranking?category=cheese&metric=protein&direction=most")
    assert rank_res.status_code == 200
    rankings = rank_res.json()
    assert len(rankings) == 2

    # Valio (26g) should be rank #1 in protein, but rank #2 in calories and fat
    assert rankings[0]["barcode"] == "6408430341917"
    assert rankings[0]["rank"] == 1
    assert rankings[0]["primary_value"] == 26.0
    assert rankings[0]["metrics"]["calories"]["rank"] == 2
    assert rankings[0]["metrics"]["fat"]["rank"] == 2

    # Coop (21g) should be rank #2 in protein, but rank #1 in calories and fat
    assert rankings[1]["barcode"] == "7340191149779"
    assert rankings[1]["rank"] == 2
    assert rankings[1]["primary_value"] == 21.0
    assert rankings[1]["metrics"]["calories"]["rank"] == 1
    assert rankings[1]["metrics"]["fat"]["rank"] == 1

    # 5. Check ranking by calories without explicit direction (defaults to least calories)
    cal_res = client.get("/products/ranking?category=cheese&metric=calories")
    assert cal_res.status_code == 200
    cal_rankings = cal_res.json()

    # Coop (298 kcal) should rank higher than Valio (330 kcal)
    assert cal_rankings[0]["barcode"] == "7340191149779"
    assert cal_rankings[0]["rank"] == 1
    assert cal_rankings[0]["primary_value"] == 298.0
    assert cal_rankings[0]["metrics"]["protein"]["rank"] == 2

    # 6. Check GET /products/{barcode} returns all-nutrient category ranks
    detail_res = client.get("/products/7340191149779")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["category_product_count"] == 2
    assert detail["metrics"]["protein"]["rank"] == 2
    assert detail["metrics"]["calories"]["rank"] == 1
    assert detail["metrics"]["fat"]["rank"] == 1


def test_auto_category_detection(client):
    mock_chicken = OpenFoodFactsProduct(
        barcode="6414891801020",
        name="Kanan Fileesuikale 2.1%",
        brand="Kotimaista",
        image_url="https://images.example/chicken.jpg",
        package_size_g=300.0,
        nutrients=[
            ParsedNutrient("protein", 23.0, "g", "reliable"),
            ParsedNutrient("calories", 110.0, "kcal", "reliable"),
            ParsedNutrient("fat", 2.1, "g", "reliable"),
        ],
        detected_category="meat",
    )

    class NotFoundSKaupatProvider:
        def fetch_product_detail(self, ean, store_id=None, app_category="general"):
            raise CatalogNotFoundError("Not in S-Kaupat")

    with patch("main.get_skaupat_provider", return_value=NotFoundSKaupatProvider()):
        with patch("services.openfoodfacts.lookup_barcode", return_value=mock_chicken):
            # 1. Post with category="auto" -> should automatically assign "meat"
            res = client.post("/products", json={"barcode": "6414891801020", "category": "auto"})
            assert res.status_code == 200
            data = res.json()
            assert data["barcode"] == "6414891801020"
            assert data["category"] == "meat"
            assert data["name"] == "Kanan Fileesuikale 2.1%"

    # 2. Ranking filtered by category "meat" should include it
    meat_rank = client.get("/products/ranking?category=meat&metric=protein")
    assert meat_rank.status_code == 200
    meat_items = meat_rank.json()
    assert any(item["barcode"] == "6414891801020" for item in meat_items)

    # 3. Ranking filtered by category "cheese" should NOT include the chicken
    cheese_rank = client.get("/products/ranking?category=cheese&metric=protein")
    assert cheese_rank.status_code == 200
    cheese_items = cheese_rank.json()
    assert not any(item["barcode"] == "6414891801020" for item in cheese_items)


def test_mount_static_web(tmp_path: Path):
    test_app = FastAPI()

    # Empty dir without index.html should not mount
    assert mount_static_web(test_app, web_dir=tmp_path) is False

    # Dir with index.html and asset should serve both root and SPA fallback
    (tmp_path / "index.html").write_text("<html><body>MVP4U Web</body></html>", encoding="utf-8")
    (tmp_path / "asset.txt").write_text("hello asset", encoding="utf-8")
    assert mount_static_web(test_app, web_dir=tmp_path) is True

    web_client = TestClient(test_app)
    root_res = web_client.get("/")
    assert root_res.status_code == 200
    assert "MVP4U Web" in root_res.text

    asset_res = web_client.get("/asset.txt")
    assert asset_res.status_code == 200
    assert asset_res.text == "hello asset"

    spa_res = web_client.get("/rankings")
    assert spa_res.status_code == 200
    assert "MVP4U Web" in spa_res.text


def test_catalog_sync_and_categories_flow(client):
    class MockSKaupatProvider:
        source_name = "s-kaupat"
        default_store_id = "513971200"

        def fetch_category_products(self, slug, store_id=None, offset=0, limit=24, app_category="cheese"):
            return 2, [
                CatalogProductSummary(
                    barcode="6408430039432",
                    name="Valio Oltermanni 1 kg",
                    brand="Valio",
                    category=app_category,
                    package_size_g=1000.0,
                    price_eur=6.99,
                    comparison_price_eur=6.99,
                    comparison_unit="KGM",
                    price_per_100g=0.699,
                    source="s-kaupat",
                )
            ]

        def fetch_product_detail(self, ean, store_id=None, app_category="cheese"):
            return CatalogProductDetail(
                barcode=ean,
                name="Valio Oltermanni 1 kg",
                brand="Valio",
                category=app_category,
                package_size_g=1000.0,
                price_eur=6.99,
                comparison_price_eur=6.99,
                comparison_unit="KGM",
                price_per_100g=0.699,
                source="s-kaupat",
                nutrients=[
                    ParsedNutrient("protein", 24.0, "g", "reliable"),
                    ParsedNutrient("calories", 350.0, "kcal", "reliable"),
                ],
            )

    with patch("main.get_skaupat_provider", return_value=MockSKaupatProvider()):
        sync_res = client.post("/catalog/sync?category=cheese&limit=5")
        assert sync_res.status_code == 200
        sync_data = sync_res.json()
        assert sync_data["status"] == "synced"
        assert sync_data["synced_items"] == 1
        assert sync_data["nutrition_fetched"] == 1

        # Second call within 24h should hit cache without calling provider
        cached_res = client.post("/catalog/sync?category=cheese&limit=5")
        assert cached_res.status_code == 200
        assert cached_res.json()["status"] == "cached"

    cats_res = client.get("/catalog/categories")
    assert cats_res.status_code == 200
    cats = {c["key"]: c for c in cats_res.json()["categories"]}
    assert cats["cheese"]["product_count"] >= 1
    assert cats["cheese"]["last_synced_at"] is not None

    price_rank = client.get("/products/ranking?category=cheese&metric=price")
    assert price_rank.status_code == 200
    items = price_rank.json()
    assert items[0]["price_eur"] == 6.99
    assert items[0]["price_per_100g"] == 0.699
    assert items[0]["metrics"]["price"]["rank"] == 1


def test_post_product_skaupat_fallback_to_openfoodfacts(client):
    class NotFoundSKaupatProvider:
        def fetch_product_detail(self, ean, store_id=None, app_category="general"):
            raise CatalogNotFoundError("Not in S-Kaupat")

    mock_off = OpenFoodFactsProduct(
        barcode="7340191140011",
        name="Marie Kjeks",
        brand="Coop",
        image_url=None,
        package_size_g=150.0,
        nutrients=[ParsedNutrient("protein", 8.6, "g", "reliable")],
        detected_category="bakery",
    )

    with patch("main.get_skaupat_provider", return_value=NotFoundSKaupatProvider()):
        with patch("services.openfoodfacts.lookup_barcode", return_value=mock_off):
            res = client.post("/products", json={"barcode": "7340191140011", "category": "auto"})
            assert res.status_code == 200
            data = res.json()
            assert data["name"] == "Marie Kjeks"
            assert data["category"] == "bakery"


def test_reject_non_ean_barcode_like_qr_url(client):
    res = client.post("/products", json={"barcode": "exp://100.115.247.108:8081", "category": "auto"})
    assert res.status_code == 400


def test_catalog_sync_token_and_expired_hash_handling(client, monkeypatch):
    monkeypatch.setenv("CATALOG_SYNC_TOKEN", "secret-demo-token")
    unauth = client.post("/catalog/sync?category=cheese&limit=5")
    assert unauth.status_code == 401

    class ExpiredHashProvider:
        default_store_id = "513971200"

        def fetch_category_products(self, **kwargs):
            raise PersistedQueryHashExpiredError("Hash rotated")

    with patch("main.get_skaupat_provider", return_value=ExpiredHashProvider()):
        expired = client.post(
            "/catalog/sync?category=cheese&limit=5&force=true",
            headers={"X-Sync-Token": "secret-demo-token"},
        )
        assert expired.status_code == 503


def test_catalog_sync_pagination_and_background_nutrition(client):
    class PagedProvider:
        source_name = "s-kaupat"
        default_store_id = "513971200"

        def fetch_category_products(self, slug, store_id=None, offset=0, limit=24, app_category="dairy"):
            if offset == 0:
                return 2, [
                    CatalogProductSummary(
                        barcode="6408430000011",
                        name="Valio Maito 1 L",
                        brand="Valio",
                        category=app_category,
                        price_eur=1.29,
                        price_per_100g=0.129,
                        source="s-kaupat",
                    )
                ]
            return 2, [
                CatalogProductSummary(
                    barcode="6408430000028",
                    name="Valio Jogurtti 1 kg",
                    brand="Valio",
                    category=app_category,
                    price_eur=2.49,
                    price_per_100g=0.249,
                    source="s-kaupat",
                )
            ]

        def fetch_product_detail(self, ean, store_id=None, app_category="dairy"):
            return CatalogProductDetail(
                barcode=ean,
                name="Valio Jogurtti 1 kg" if ean.endswith("28") else "Valio Maito 1 L",
                brand="Valio",
                category=app_category,
                price_eur=1.29,
                price_per_100g=0.129,
                source="s-kaupat",
                nutrients=[ParsedNutrient("protein", 3.5, "g", "reliable")],
            )

    provider = PagedProvider()
    with patch("main.get_skaupat_provider", return_value=provider), patch("main._run_background_nutrition"):
        first_page = client.post("/catalog/sync?category=dairy&offset=0&limit=1&background_nutrition=true")
        assert first_page.status_code == 200
        assert first_page.json()["synced_items"] == 1
        assert first_page.json()["nutrition_fetched"] == 0

        # Offset > 0 should bypass the offset=0 24h cache
        second_page = client.post("/catalog/sync?category=dairy&offset=1&limit=1&background_nutrition=true")
        assert second_page.status_code == 200
        assert second_page.json()["status"] == "synced"
        assert second_page.json()["synced_items"] == 1

    cats_res = client.get("/catalog/categories")
    assert cats_res.status_code == 200
    dairy_cat = {c["key"]: c for c in cats_res.json()["categories"]}["dairy"]
    assert dairy_cat["product_count"] == 2
    assert dairy_cat["total_remote_items"] == 2
    assert dairy_cat["is_stale"] is False


def test_per_metric_directions_query_and_post_payload(client):
    p_high = OpenFoodFactsProduct(
        barcode="6400000000011",
        name="High Cal High Prot",
        brand="BrandA",
        image_url=None,
        package_size_g=200.0,
        nutrients=[
            ParsedNutrient("protein", 30.0, "g", "reliable"),
            ParsedNutrient("calories", 400.0, "kcal", "reliable"),
        ],
        detected_category="cheese",
    )
    p_low = OpenFoodFactsProduct(
        barcode="6400000000028",
        name="Low Cal Low Prot",
        brand="BrandB",
        image_url=None,
        package_size_g=200.0,
        nutrients=[
            ParsedNutrient("protein", 12.0, "g", "reliable"),
            ParsedNutrient("calories", 180.0, "kcal", "reliable"),
        ],
        detected_category="cheese",
    )

    class NotFoundSKaupatProvider:
        def fetch_product_detail(self, ean, store_id=None, app_category="general"):
            raise CatalogNotFoundError("Not in S-Kaupat")

    with patch("main.get_skaupat_provider", return_value=NotFoundSKaupatProvider()):
        with patch("services.openfoodfacts.lookup_barcode", side_effect=[p_high, p_low]):
            client.post("/products", json={"barcode": "6400000000011", "category": "cheese"})
            post_res = client.post(
                "/products",
                json={
                    "barcode": "6400000000028",
                    "category": "cheese",
                    "directions": {"protein": "least", "calories": "most"},
                },
            )
            assert post_res.status_code == 200
            posted = post_res.json()
            assert posted["metrics"]["protein"]["rank"] == 1
            assert posted["metrics"]["calories"]["rank"] == 2

    # Query ranking with directions overriding both primary and secondary metrics
    rank_res = client.get(
        "/products/ranking?category=cheese&metric=calories&directions=calories:most,protein:least"
    )
    assert rank_res.status_code == 200
    items = rank_res.json()
    assert items[0]["barcode"] == "6400000000011"
    assert items[0]["primary_direction"] == "most"
    assert items[0]["rank"] == 1
    assert items[0]["metrics"]["protein"]["rank"] == 2

    # Single product detail respects ?directions=...
    detail_res = client.get("/products/6400000000028?directions=calories:most,protein:least")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["metrics"]["protein"]["rank"] == 1
    assert detail["metrics"]["calories"]["rank"] == 2
