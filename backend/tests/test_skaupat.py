from unittest.mock import MagicMock, patch
import pytest

from services.providers.base import (
    CatalogNotFoundError,
    CatalogRateLimitError,
    PersistedQueryHashExpiredError,
)
from services.providers.skaupat import (
    SKaupatProvider,
    compute_price_per_100g,
    parse_finnish_nutrients,
    parse_package_size_g,
)


def test_parse_package_size_and_unit_price():
    assert parse_package_size_g(name="Valio Oltermanni kermajuusto e1 kg") == 1000.0
    assert parse_package_size_g(name="Coop Mozzarella 150 g") == 150.0
    assert parse_package_size_g(consumer_size=0.5, consumer_unit="KG") == 500.0

    # From comparisonPrice in KGM
    assert compute_price_per_100g(4.99, 9.98, "KGM") == pytest.approx(0.998)
    # Fallback from package size
    assert compute_price_per_100g(2.50, None, None, 250.0) == pytest.approx(1.0)


def test_parse_finnish_nutrients():
    groups = [
        {
            "referenceQuantity": "100 g",
            "nutrients": [
                {"name": "Energia", "value": "2\xa0683 kJ / 641 kcal"},
                {"name": "Proteiinia", "value": "24,5 g"},
                {"name": "Hiilihydraattia", "value": "< 0,5 g"},
                {"name": "Rasvaa", "value": "31 g"},
                {"name": "Ravintokuitua", "value": "0 g"},
            ],
        }
    ]
    parsed = {n.metric: n for n in parse_finnish_nutrients(groups)}
    assert parsed["calories"].value == 641.0
    assert parsed["calories"].unit == "kcal"
    assert parsed["protein"].value == 24.5
    assert parsed["carbohydrates"].quality_status == "unreliable"
    assert parsed["carbohydrates"].value is None
    assert parsed["fat"].value == 31.0
    assert parsed["fibre"].value == 0.0


def test_fetch_category_products_success():
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "data": {
            "store": {
                "products": {
                    "total": 42,
                    "productListItems": [
                        {
                            "labels": [],
                            "product": {
                                "ean": "6408430039432",
                                "name": "Valio Oltermanni kermajuusto e1 kg",
                                "brandName": "Valio Oltermanni",
                                "price": 6.99,
                                "comparisonPrice": 6.99,
                                "comparisonUnit": "KGM",
                                "pricing": {"currentPrice": 6.99, "comparisonUnit": "KG"},
                                "productDetails": {
                                    "productImages": {
                                        "mainImage": {
                                            "urlTemplate": "https://cdn.s-cloud.fi/v1/{MODIFIERS}/img.{EXTENSION}"
                                        }
                                    }
                                },
                            },
                        }
                    ],
                }
            }
        }
    }

    provider = SKaupatProvider(min_interval_s=0.0)
    with patch.object(provider._client, "get", return_value=mock_resp):
        total, items = provider.fetch_category_products(
            "juustot-tofut-ja-kasvipohjaiset/pala-ja-viipalejuustot",
            app_category="cheese",
        )

    assert total == 42
    assert len(items) == 1
    assert items[0].barcode == "6408430039432"
    assert items[0].category == "cheese"
    assert items[0].price_eur == 6.99
    assert items[0].price_per_100g == pytest.approx(0.699)
    assert items[0].image_url == "https://cdn.s-cloud.fi/v1/w384_q75/img.jpg"


def test_rate_limit_and_hash_expiry_errors():
    provider = SKaupatProvider(min_interval_s=0.0)

    resp_429 = MagicMock(status_code=429)
    with patch.object(provider._client, "get", return_value=resp_429):
        with pytest.raises(CatalogRateLimitError):
            provider.fetch_product_detail("6408430030309")

    resp_expired = MagicMock(status_code=200)
    resp_expired.json.return_value = {
        "errors": [{"message": "PersistedQueryNotFound", "extensions": {"code": "PERSISTED_QUERY_NOT_FOUND"}}]
    }
    with patch.object(provider._client, "get", return_value=resp_expired):
        with pytest.raises(PersistedQueryHashExpiredError):
            provider.fetch_product_detail("6408430030309")

    resp_empty = MagicMock(status_code=200)
    resp_empty.json.return_value = {"data": {"product": None}}
    with patch.object(provider._client, "get", return_value=resp_empty):
        with pytest.raises(CatalogNotFoundError):
            provider.fetch_product_detail("0000000000000")
