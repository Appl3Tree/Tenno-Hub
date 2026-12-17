"""Verify the pinned native-faction enemy lists against public Wiki revisions."""
import argparse
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--manifest", default="scripts/data/regional-enemy-lists.v1.json")
args = parser.parse_args()
manifest = json.loads(Path(args.manifest).read_text(encoding="utf8"))
for region in manifest["regions"]:
    query = urllib.parse.urlencode(dict(action="query", prop="revisions", rvprop="ids|content",
                                        rvslots="main", revids=region["revision"], format="json",
                                        formatversion=2, maxlag=5))
    request = urllib.request.Request("https://wiki.warframe.com/api.php?" + query,
                                     headers={"User-Agent": "TennoHubResearch/1.0 (acquisition verification)"})
    with urllib.request.urlopen(request, timeout=30) as response:
        page = json.load(response)["query"]["pages"][0]
    revision = page["revisions"][0]
    assert revision["revid"] == region["revision"] and page["title"] == region["page"]
    section = revision["slots"]["main"]["content"].split("==Enemies==")[1].split("==")[0]
    table = section.split("{|", 1)[1].split("|}", 1)[0]
    factions = re.findall(r"\{\{Faction\|([^}]+)\}\}", table)
    cells = re.split(r'(?m)^\| style="text-align: left; vertical-align: top; "\s*\|\s*', table)
    assert len(cells) == len(factions) + 1
    names = re.findall(r"\{\{E\|([^}|]+)", cells[1 + factions.index(region["faction"])])
    assert len(set(region["enemies"])) == len(region["enemies"])
    assert set(region["enemies"]).issubset(names), region["page"]
    non_survival = bool(re.search(r"Survival.*(?:lists|following)|lists.*Survival", section, re.I))
    assert non_survival == region["nonSurvival"], region["page"]
    print(region["page"], revision["revid"], len(region["enemies"]))
    time.sleep(0.3)
