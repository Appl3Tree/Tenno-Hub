"""Refresh structured Normal Circuit and individual augment acquisition facts."""
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path


def query(params):
    url = "https://wiki.warframe.com/api.php?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "TennoHubResearch/1.0 (acquisition verification)"})
    with urllib.request.urlopen(req, timeout=45) as response:
        return json.load(response)


page = query({"action": "parse", "page": "The_Circuit", "prop": "wikitext|revid", "format": "json"})["parse"]
source = page["wikitext"]["*"]
start = source.index("<caption>Normal Circuit Warframe Rotation</caption>")
end = source.index("</table>", start)
rewards = []
for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", source[start:end], re.S):
    week = re.search(r"<th>Week (\d+)</th>", row)
    if not week:
        continue
    pairs = re.findall(r"\{\{WF\|([^{}|]+)\}\}<br\s*/?>\(\{\{M\|([^{}|]+)\}\}\)", row)
    if len(pairs) != 3:
        raise ValueError("Unexpected Normal Circuit row for week " + week.group(1))
    rewards.extend({"week": int(week.group(1)), "warframe": frame, "augment": mod} for frame, mod in pairs)
if len(rewards) != 33 or len({r["augment"] for r in rewards}) != 33 or not page["revid"]:
    raise ValueError("Normal Circuit rotation changed. Review the source before updating.")

titles = {"Steel Meridian": "General", "Arbiters of Hexis": "Maxim", "Cephalon Suda": "Genius",
          "The Perrin Sequence": "Partner", "Red Veil": "Exalted", "New Loka": "Flawless", "Conclave": "Tempest"}
for offset in range(0, len(rewards), 12):
    batch = rewards[offset:offset + 12]
    data = query({"action": "query", "titles": "|".join(r["augment"] for r in batch), "redirects": "1",
                  "prop": "revisions", "rvprop": "ids|content", "rvslots": "main",
                  "format": "json", "formatversion": "2"})["query"]
    pages = {p["title"].replace("_", " ").casefold(): p for p in data["pages"]}
    redirects = {p["from"].casefold(): p["to"].casefold() for p in data.get("redirects", [])}
    for reward in batch:
        name = reward["augment"].casefold()
        item = pages.get(redirects.get(name, name))
        if not item or not item.get("revisions"):
            raise ValueError("Missing augment page: " + reward["augment"])
        revision = item["revisions"][0]
        content = revision["slots"]["main"]["content"]
        section = re.search(r"==\s*Acquisition\s*==(.*?)(?=\n==[^=]|\Z)", content, re.S | re.I)
        if not section:
            raise ValueError("Missing acquisition section: " + reward["augment"])
        bullets = [b.strip() for b in section.group(1).splitlines() if b.startswith("*")]
        if len(bullets) != 2 or not any("[[The Circuit]]" in b for b in bullets):
            raise ValueError("Review acquisition methods: " + reward["augment"] + " " + str(bullets))
        vendor = next(b for b in bullets if "[[The Circuit]]" not in b).replace("\u200d", " ").replace("\u200b", " ")
        factions = re.findall(r"rank of\s*'''([^']+?)\s*'''\s*(?:under|in)\s+(?:the\s+)?\{\{Faction\|([^}]+)\}\}", vendor, re.I)
        if "{{sc|25,000}}" not in vendor or len(factions) not in (2, 3) or any(titles.get(f) != rank for rank, f in factions):
            raise ValueError("Review augment vendor: " + reward["augment"] + " " + vendor)
        reward["wikiRevision"] = revision["revid"]
        reward["wikiTitle"] = item["title"]
        reward["factions"] = [{"name": f, "rank": rank} for rank, f in factions]
    time.sleep(1)
result = {"schemaVersion": 1, "revision": page["revid"], "rewards": rewards}
Path("scripts/data/wiki-normal-circuit-augments.v1.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
print("Normal Circuit revision", page["revid"], "with", len(rewards), "individually reviewed augment pages")
