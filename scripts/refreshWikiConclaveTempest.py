"""Refresh the Conclave Tempest vendor facts from the Wiki's structured offers."""
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

params = urllib.parse.urlencode({"action": "parse", "page": "Conclave", "prop": "wikitext|revid", "format": "json"})
request = urllib.request.Request("https://wiki.warframe.com/api.php?" + params,
                                 headers={"User-Agent": "TennoHubResearch/1.0 (acquisition verification)"})
with urllib.request.urlopen(request, timeout=45) as response:
    page = json.load(response)["parse"]
source = page["wikitext"]["*"]
if "One free Tempest-rank [[Mod]] or [[Sigil]]" not in source:
    raise ValueError("Review the Conclave promotion reward.")
offers = []
for row in re.findall(r"\{\{SynOfferBox\|([^{}]+)\}\}", source):
    fields = row.split("|")
    if len(fields) != 5 or fields[4] != "Rank 3: Tempest":
        continue
    offers.append({"name": fields[2], "standing": int(fields[3].replace(",", ""))})
if len(offers) < 29 or len({o["name"] for o in offers}) != len(offers):
    raise ValueError("Review the Conclave Tempest table.")
result = {"schemaVersion": 1, "revision": page["revid"], "rank": 3, "title": "Tempest",
          "promotionReward": "One free Tempest-rank Mod or Sigil", "offers": offers}
Path("scripts/data/wiki-conclave-tempest.v1.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
print("Conclave revision", page["revid"], "Tempest offers", len(offers))
