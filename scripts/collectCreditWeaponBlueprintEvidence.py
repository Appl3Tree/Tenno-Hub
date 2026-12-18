from pathlib import Path
import collections
import gzip
import hashlib
import json
import re
import time
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "scripts/data/acquisition-overhaul"
EXPORT = ROOT / "external/warframe-public-export-plus/raw"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    routes_path = ROOT / "public/data/acquisition-routes.v2.auto.json.gz"
    with gzip.open(routes_path, "rt", encoding="utf-8") as stream:
        routes = json.load(stream)["acquisitionRoutes"]
    recipes_path = EXPORT / "ExportRecipes.json"
    recipes = read_json(recipes_path)
    weapons = read_json(EXPORT / "ExportWeapons.json")
    names = read_json(EXPORT / "dict.en.json")
    by_item = collections.defaultdict(list)
    for route in routes:
        by_item[route["rewardItemId"]].append(route)
    with gzip.open(DATA / "candidate-items.v1.jsonl.gz", "rt", encoding="utf-8") as stream:
        items = {item["id"]: item for item in map(json.loads, stream)}
    certified = {e["itemId"] for e in read_json(DATA / "credit-blueprint-certifications.v1.json")["entries"]}
    cohort = {}
    for route in routes:
        name = route["rewardAlias"]["value"]
        if route["sourceId"] != "data:market/credits" or not name.endswith(" Blueprint"):
            continue
        item_id = route["rewardItemId"]
        recipe = recipes.get(item_id.removeprefix("items:"), {})
        weapon = weapons.get(recipe.get("resultType"), {})
        if not weapon or recipe.get("consumeOnUse") is not True:
            continue
        title = name.removesuffix(" Blueprint")
        cohort[item_id] = {
            "itemId": item_id, "name": name, "page": title.replace(" ", "_"),
            "price": recipe.get("creditsCost"), "result": recipe.get("resultType"),
            "masteryRank": weapon.get("masteryReq", 0),
            "routeCount": len(by_item[item_id]), "recipeCount": len(items[item_id]["recipeIds"]),
            "alreadyCertified": item_id in certified,
        }
        entry = cohort[item_id]
        valid = (not recipe.get("excludeFromMarket") and recipe.get("tradable") is False
                 and names.get(weapon.get("name")) == title
                 and len(by_item[item_id]) == 1 and not entry["recipeCount"]
                 and route["costs"] == [{"currencyId": "currency:credits", "amount": entry["price"]}]
                 and not route["inputs"] and not route["prerequisites"]
                 and route["chance"].get("kind") == "known" and route["chance"].get("value") == 1
                 and route["quantityMin"] == route["quantityMax"] == 1)
        entry["structuralCheck"] = valid
    entries = sorted(cohort.values(), key=lambda e: e["name"].casefold())
    for start in range(0, len(entries), 40):
        batch = entries[start:start + 40]
        titles = "|".join(e["page"].replace("_", " ") for e in batch)
        query = urllib.parse.urlencode({"action": "query", "format": "json", "formatversion": 2,
            "prop": "revisions", "rvprop": "ids|content", "rvslots": "main", "redirects": 1, "titles": titles})
        request = urllib.request.Request("https://wiki.warframe.com/api.php?" + query,
            headers={"User-Agent": "TennoHubResearch/1.0 (catalog evidence review)"})
        with urllib.request.urlopen(request, timeout=45) as response:
            result = json.load(response)["query"]
        pages = {p["title"].casefold(): p for p in result["pages"]}
        redirects = {r["from"].casefold(): r["to"].casefold() for r in result.get("redirects", [])}
        for entry in batch:
            title = entry["page"].replace("_", " ")
            key = title.casefold()
            page = pages.get(redirects.get(key, key))
            entry["status"] = "individual review"
            if not page or "revisions" not in page:
                entry["reason"] = "Wiki page unavailable"
                continue
            revision = page["revisions"][0]
            entry["revision"] = revision["revid"]
            entry["wikiTitle"] = page["title"]
            text = revision["slots"]["main"]["content"]
            match = re.search(r"(?im)^==\s*Acquisition\s*==\s*\n(.*?)(?=^==[^=]|\Z)", text, re.S | re.M)
            section = match.group(1).strip() if match else ""
            entry["acquisitionExcerpt"] = section[:1500]
            expected = "The " + title + "'s blueprint can be purchased from the [[Market]]."
            lines = [line.strip() for line in section.splitlines() if line.strip()]
            simple = (len(lines) >= 2 and lines[0] == expected and lines[1] == "{{BuildAutomatic|type=Weapon}}"
                      and all(re.fullmatch(r"This weapon can be sold for \{\{cc\|[\d,]+\}\}\.", line)
                              for line in lines[2:]))
            if entry["alreadyCertified"]:
                entry["status"] = "certified"
            elif entry["structuralCheck"] and simple and page["title"] == title:
                entry["status"] = "ready for review"
            else:
                entry["reason"] = ", ".join(reason for condition, reason in [
                    (not entry["structuralCheck"], "additional route or structural mismatch"),
                    (not simple, "nonstandard acquisition section"),
                    (page["title"] != title, "Wiki redirect or title mismatch")] if condition)
        time.sleep(1)
    output = {"schemaVersion": 1, "observedAt": "2026-12-18",
              "scope": "Credit Market weapon blueprint research inventory",
              "routeSnapshotSha256": sha(routes_path), "officialRecipesSha256": sha(recipes_path),
              "officialWeaponsSha256": sha(EXPORT / "ExportWeapons.json"),
              "entries": entries}
    (DATA / "credit-weapon-blueprint-review-queue.v1.json").write_text(
        json.dumps(output, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(dict(collections.Counter(e["status"] for e in entries)))


if __name__ == "__main__":
    main()
