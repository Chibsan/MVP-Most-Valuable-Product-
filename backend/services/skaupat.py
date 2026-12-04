# backend/services/skaupat.py
import json
import re
import time
from typing import Any, Dict, List, Optional
import httpx

SKAUPAT_BASE = "https://www.s-kaupat.fi/tuotteet/maito-munat-ja-rasvat"
TARGET_CATEGORIES = [
    {"id": "maidot-ja-piimat", "name": "Maidot ja piimät"},
    {"id": "kasvipohjaiset-juomat", "name": "Kasvipohjaiset juomat"},
    {"id": "kermat", "name": "Kermat"},
    {"id": "ruoanvalmistustuotteet", "name": "Ruoanvalmistustuotteet"},
    {"id": "jogurtit", "name": "Jogurtit"},
    {"id": "viilit", "name": "Viilit"},
    {"id": "rahkat-vanukkaat-ja-jalkiruoka", "name": "Rahkat, vanukkaat ja jälkiruoka"},
    {"id": "munat", "name": "Munat"},
    {"id": "rasvat", "name": "Rasvat"},
]

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "fi-FI,fi;q=0.9,en;q=0.8",
}

# Simple TTL cache (30 minutes) so repeated requests from the app are instant
_CACHE: Dict[str, Any] = {"timestamp": 0.0, "data": None}
CACHE_TTL_SECONDS = 1800


async def _fetch_off_nutrition(
    client: httpx.AsyncClient, ean: str
) -> Dict[str, float]:
    """Fetch protein, calories, carbs, fat, and fiber per 100g from Open Food Facts."""
    default_macros = {
        "protein": 0.0,
        "calories": 0.0,
        "carbs": 0.0,
        "fat": 0.0,
        "fiber": 0.0,
    }
    if not ean:
        return default_macros

    url = f"https://world.openfoodfacts.org/api/v2/product/{ean}.json"
    try:
        resp = await client.get(url, timeout=6.0)
        if resp.status_code != 200:
            return default_macros
        payload = resp.json()
        nutriments = payload.get("product", {}).get("nutriments", {})
        return {
            "protein": round(float(nutriments.get("proteins_100g", 0) or 0), 1),
            "calories": round(float(nutriments.get("energy-kcal_100g", 0) or 0), 0),
            "carbs": round(float(nutriments.get("carbohydrates_100g", 0) or 0), 1),
            "fat": round(float(nutriments.get("fat_100g", 0) or 0), 1),
            "fiber": round(float(nutriments.get("fiber_100g", 0) or 0), 1),
        }
    except Exception:
        return default_macros


def _extract_products_from_next_data(html: str) -> List[Dict[str, Any]]:
    """Parse Next.js __NEXT_DATA__ script tag from S-kaupat category HTML."""
    match = re.search(
        r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>',
        html,
        re.DOTALL,
    )
    if not match:
        return []

    try:
        data = json.loads(match.group(1))
    except json.JSONDecodeError:
        return []

    # Walk Apollo cache / pageProps to collect product items with ean & price
    products: List[Dict[str, Any]] = []
    seen_eans = set()

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            ean = node.get("ean")
            name = node.get("name")
            price = node.get("price")
            if ean and name and isinstance(price, (int, float)) and ean not in seen_eans:
                seen_eans.add(ean)
                products.append(
                    {
                        "id": str(ean),
                        "ean": str(ean),
                        "name": str(name),
                        "price": round(float(price), 2),
                        "unit": str(node.get("comparisonUnit") or "1 kpl"),
                    }
                )
            for val in node.values():
                walk(val)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(data)
    return products[:15]


async def get_skaupat_catalog(force_refresh: bool = False) -> List[Dict[str, Any]]:
    """Fetch live S-kaupat categories + Open Food Facts macros with caching."""
    now = time.time()
    if (
        not force_refresh
        and _CACHE["data"] is not None
        and (now - _CACHE["timestamp"]) < CACHE_TTL_SECONDS
    ):
        return _CACHE["data"]

    categories_output: List[Dict[str, Any]] = []

    async with httpx.AsyncClient(headers=HEADERS, follow_redirects=True) as client:
        for cat in TARGET_CATEGORIES:
            cat_url = f"{SKAUPAT_BASE}/{cat['id']}"
            raw_products: List[Dict[str, Any]] = []
            try:
                resp = await client.get(cat_url, timeout=10.0)
                if resp.status_code == 200:
                    raw_products = _extract_products_from_next_data(resp.text)
            except Exception:
                raw_products = []

            enriched_products: List[Dict[str, Any]] = []
            for item in raw_products:
                macros = await _fetch_off_nutrition(client, item["ean"])
                enriched_products.append(
                    {
                        "id": item["id"],
                        "name": item["name"],
                        "price": item["price"],
                        "unit": item["unit"],
                        "nutritionPer100g": macros,
                    }
                )

            categories_output.append(
                {
                    "id": cat["id"],
                    "name": cat["name"],
                    "products": enriched_products,
                }
            )

    if any(len(c["products"]) > 0 for c in categories_output):
        _CACHE["timestamp"] = now
        _CACHE["data"] = categories_output

    return categories_output