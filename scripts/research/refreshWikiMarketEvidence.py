"""Refresh the scoped Wiki Market evidence snapshot. Run after generating routes.

This uses the public MediaWiki API and pinned page revisions. Only extracted facts
are stored. Review unresolved entries before publishing a refreshed snapshot.
"""
import datetime
import gzip
import html
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = "https://wiki.warframe.com"
HEADERS = {"User-Agent": "TennoHubResearch/1.0 (acquisition verification)"}
MARKET_REVISION = 2808502
TITLE_OVERRIDES = {
    "route:f5bcff418e8d85b95c2caf4a": "Phaedra",
    "route:verified-market-blueprint/health-restore": "Health_Restore",
}
OFFICIAL_AVAILABILITY = {
    "Cortege": "https://www.warframe.com/en/patch-notes/pc/29-6-0",
    "Morgha": "https://www.warframe.com/en/patch-notes/pc/29-6-0",
    "Mandonel": "https://www.warframe.com/en/patch-notes/pc/35-0-0",
    "Spinnerex": "https://www.warframe.com/en/patch-notes/pc/39-0-0",
    "Scyotid": "https://www.warframe.com/en/patch-notes/pc/39-0-0",
}
OUTPUT = Path("scripts/data/acquisition-overhaul/wiki-market-evidence.v1.json")

def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=45) as response:
        return response.read().decode("utf-8")

def plain(value):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", value)).split())

def market_index():
    page = get(f"{ROOT}/w/index.php?title=Market&oldid={MARKET_REVISION}")
    index = {}
    for block in page.split('<div class="marketBox">')[1:]:
        name = re.search(r'<div class="marketBoxName">(.*?)</div>', block, re.S)
        if not name:
            continue
        label = "".join(html.unescape(re.sub(r"<[^>]+>", "", name.group(1))).split()).casefold()
        prices = []
        for price in re.finditer(r'<span class="marketBoxPrice">([\d,]+)</span>', block):
            currencies = re.findall(r'<a href="/w/(Credits|Platinum)"', block[max(0, price.start()-1500):price.start()])
            if currencies:
                prices.append((currencies[-1], int(price.group(1).replace(",", ""))))
        target = re.search(r'href="/w/([^"]+)"', name.group(1))
        index.setdefault(label, []).append((prices, html.unescape(target.group(1)) if target else ""))
    return index

def revisions(titles):
    result = {}
    for start in range(0, len(titles), 40):
        batch = titles[start:start+40]
        query = urllib.parse.urlencode({"action": "query", "titles": "|".join(batch), "redirects": "1",
            "prop": "revisions", "rvprop": "ids|timestamp", "format": "json", "formatversion": "2"})
        data = json.loads(get(ROOT + "/api.php?" + query)).get("query", {})
        for page in data.get("pages", []):
            rev = (page.get("revisions") or [{}])[0]
            result[page["title"].casefold().replace(" ", "_")] = (rev.get("revid"), page["title"])
        for alias in data.get("normalized", []) + data.get("redirects", []):
            target = alias["to"].casefold().replace(" ", "_")
            if target in result:
                result[alias["from"].casefold().replace(" ", "_")] = result[target]
        time.sleep(0.4)
    return result

def main():
    routes = json.load(gzip.open("public/data/acquisition-routes.v2.auto.json.gz"))["acquisitionRoutes"]
    selected = []
    for route in routes:
        evidence = route["evidence"]
        verified = any(e["dataset"] in ("WFCD: Market item prices", "Warframe Public Export: ExportRecipes",
            "Warframe Wiki: Market revision", "Warframe official: Market availability") for e in evidence)
        unresolved = (route["sourceId"] == "data:market/platinum" and route["availability"] == "unknown"
            and route["rewardItemId"].startswith("items:") and "BasePowerSuit" not in route["rewardItemId"])
        if (verified or unresolved) and route["sourceId"] in ("data:market/platinum", "data:market/credits"):
            selected.append(route)
    index = market_index()
    facts, pending = [], []
    for route in selected:
        currency = "Platinum" if route["sourceId"].endswith("platinum") else "Credits"
        price = route["costs"][0]["amount"] if len(route["costs"]) == 1 else None
        name = route["rewardAlias"]["value"].replace("<ARCHWING> ", "")
        label = "".join(name.split()).casefold()
        entries = index.get(label, [])
        matched = [entry for entry in entries if (currency, price) in entry[0]]
        base = {"routeId": route["id"], "itemId": route["rewardItemId"], "currency": currency, "price": price}
        if name in OFFICIAL_AVAILABILITY and currency == "Platinum":
            facts.append({**base, "title": name, "field": "Official availability and catalog price", "label": name,
                "sourceUrl": OFFICIAL_AVAILABILITY[name]})
        elif len(matched) == 1:
            facts.append({**base, "title": "Market", "revision": MARKET_REVISION, "field": "Market listing", "label": name})
        else:
            title = TITLE_OVERRIDES.get(route["id"]) or (entries[0][1] if len(entries) == 1 else re.sub(r" Blueprint$", "", name).replace(" ", "_"))
            pending.append((base, title, name))
    titles = sorted({title for _, title, _ in pending if title})
    revs = revisions(titles)
    pages = {}
    for title in titles:
        revision, resolved = revs.get(title.casefold().replace(" ", "_"), (None, title))
        if not revision:
            continue
        if revision not in pages:
            pages[revision] = plain(get(f"{ROOT}/w/index.php?oldid={revision}"))
            time.sleep(0.4)
        # Retain only the price field, never page text.
    unresolved = []
    for base, title, name in pending:
        revision, resolved = revs.get(title.casefold().replace(" ", "_"), (None, title))
        text = pages.get(revision, "")
        field = r"Market Price" if base["currency"] == "Platinum" else r"Blueprints? Price"
        match = re.search(field + r"\s*:\s*([\d,]+)", text, re.I)
        actual = int(match.group(1).replace(",", "")) if match else None
        if actual == base["price"] and revision:
            facts.append({**base, "title": resolved, "revision": revision, "field": "Item infobox", "label": name})
        else:
            unresolved.append({**base, "title": resolved, "revision": revision, "observedPrice": actual,
                "reason": "Price absent or differs on the item infobox"})
    facts.sort(key=lambda x: x["routeId"])
    unresolved.sort(key=lambda x: x["routeId"])
    result = {"schemaVersion": 1, "observedAt": datetime.date.today().isoformat(),
        "marketRevision": MARKET_REVISION, "facts": facts, "unresolved": unresolved}
    OUTPUT.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Verified {len(facts)} prices; {len(unresolved)} need individual review; {len(pages)} item revisions read.")

if __name__ == "__main__":
    main()
