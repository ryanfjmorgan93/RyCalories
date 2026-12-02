"""List every installed skill (PC, repo or claude.ai chat): the full catalogue for judging against a job, or a quick keyword rank.

Usage: python -I inventory.py [--project DIR] --dump FILE          (full catalogue as TSV, the main mode)
       python -I inventory.py [--project DIR] [--top N] [--all] word [word ...]   (quick keyword rank)

Reads SKILL.md frontmatter straight from disk, because Claude Code's own skill listing drops descriptions
once many skills are installed. Sources: ~/.claude/skills (user), plugin caches (~/.claude/plugins/cache,
newest version only, marked on/off from settings.json enabledPlugins), the Claude app's plugins
(%APPDATA%/Claude/rpm), DIR/.claude/skills for the project, and DIR/docs/skills (a repo playbook library such
as Valet's, marked "library"), and /mnt/skills (where a claude.ai chat's code tool sees Anthropic's and Ry's
uploaded skills). Sources that do not exist are skipped, so the same script runs in a cloud thread with only
the repo, or in a claude.ai chat with no repo. Stdlib only; reads files, writes nothing but the --dump output.
"""
import json
import os
import pathlib
import re
import sys

HOME = pathlib.Path.home()
CLAUDE_AI = pathlib.Path("/mnt/skills")  # a claude.ai chat's skill folder; absent on the PC and in repo threads


def front(md: pathlib.Path) -> tuple[str, str]:
    """(name, description) from a SKILL.md's YAML frontmatter, tolerant of folded and quoted values."""
    try:
        text = md.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return md.parent.name, ""
    m = re.match(r"^---\s*\n(.*?)\n---", text, re.S)
    block = m.group(1) if m else ""
    name = re.search(r"^name:\s*(.+)$", block, re.M)
    desc = re.search(r"^description:\s*(.*(?:\n[ \t]+.*)*)", block, re.M)
    clean = lambda s: re.sub(r"\s+", " ", s.strip().strip("'\"").replace(">-", "").replace("|", "")).strip()
    return (clean(name.group(1)) if name else md.parent.name), (clean(desc.group(1)) if desc else "")


def plugin_states() -> dict[str, bool]:
    try:
        return json.loads((HOME / ".claude" / "settings.json").read_text(encoding="utf-8")).get("enabledPlugins", {})
    except (OSError, ValueError):
        return {}


def collect(project: pathlib.Path | None) -> list[dict]:
    rows, states = [], plugin_states()
    for md in sorted((HOME / ".claude" / "skills").glob("*/SKILL.md")):
        n, d = front(md)
        rows.append(dict(name=n, where="user", on=True, desc=d, path=md))
    newest: dict[tuple, pathlib.Path] = {}  # (marketplace, plugin, skill) -> newest cached copy
    for md in (HOME / ".claude" / "plugins" / "cache").rglob("SKILL.md"):
        parts = md.relative_to(HOME / ".claude" / "plugins" / "cache").parts
        if len(parts) < 4 or "skills" not in parts:
            continue
        key = (parts[0], parts[1], md.parent.name)
        if key not in newest or md.stat().st_mtime > newest[key].stat().st_mtime:
            newest[key] = md
    for (market, plugin, _), md in sorted(newest.items()):
        n, d = front(md)
        rows.append(dict(name=f"{plugin}:{n}", where=f"plugin {plugin}@{market}",
                         on=states.get(f"{plugin}@{market}", False), desc=d, path=md))
    app = pathlib.Path(os.environ.get("APPDATA", "")) / "Claude" / "rpm"
    seen = set()
    for md in app.rglob("SKILL.md") if app.is_dir() else []:
        root = next((p for p in md.parents if (p / ".claude-plugin" / "plugin.json").is_file()), None)
        plugin = json.loads((root / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8")).get("name", "?") if root else "?"
        n, d = front(md)
        if (plugin, n) in seen:
            continue
        seen.add((plugin, n))
        rows.append(dict(name=f"{plugin}:{n}", where="claude app plugin", on=True, desc=d, path=md))
    if project and (project / ".claude" / "skills").is_dir():
        for md in sorted((project / ".claude" / "skills").glob("*/SKILL.md")):
            n, d = front(md)
            rows.append(dict(name=n, where=f"project {project.resolve().name}", on=True, desc=d, path=md))
    if project and (project / "docs" / "skills").is_dir():  # a repo playbook library (Valet): opened on demand, not auto-loaded
        for md in sorted((project / "docs" / "skills").rglob("SKILL.md")):
            n, d = front(md)
            rows.append(dict(name=n, where=f"library {md.parent.relative_to(project).as_posix()}", on=True,
                             state="library", desc=d, path=md))
    if CLAUDE_AI.is_dir():
        for md in sorted(CLAUDE_AI.rglob("SKILL.md")):
            n, d = front(md)
            rows.append(dict(name=n, where=f"claude.ai {md.relative_to(CLAUDE_AI).parts[0]}", on=True, desc=d, path=md))
    return rows


def state(row: dict) -> str:
    return row.get("state") or ("ON" if row["on"] else "off")


def score(row: dict, words: list[str]) -> int:
    """Keyword hits at the start of a word ("splat" finds "splatting", "4d" skips "cinema4d"); name hits weigh 3."""
    name, desc = row["name"].lower(), row["desc"].lower()
    pats = [re.compile(r"(?<![a-z0-9])" + re.escape(w)) for w in words]
    return sum(3 * bool(p.search(name)) + len(p.findall(desc)) for p in pats)


def dedupe(rows: list[dict]) -> list[dict]:
    """One row per skill when the same skill is installed in several places (first source wins)."""
    seen, out = set(), []
    for r in rows:
        key = (r["name"].split(":")[-1], r["desc"][:120])
        if key not in seen:
            seen.add(key); out.append(r)
    return out


def main() -> None:
    args = sys.argv[1:]
    project = top = None
    if "--project" in args:
        i = args.index("--project"); project = pathlib.Path(args[i + 1]); del args[i:i + 2]
    if "--top" in args:
        i = args.index("--top"); top = int(args[i + 1]); del args[i:i + 2]
    dump = None
    if "--dump" in args:
        i = args.index("--dump"); dump = pathlib.Path(args[i + 1]); del args[i:i + 2]
    show_all = "--all" in args
    words = [w.lower() for w in args if w != "--all"]
    sys.stdout.reconfigure(encoding="utf-8")
    rows = dedupe(collect(project))
    assert score(dict(name="cinema4d", desc=""), ["4d"]) == 0 and score(dict(name="x", desc="splatting"), ["splat"]) == 1
    assert state(dict(on=True, state="library")) == "library" and state(dict(on=False)) == "off"
    lib = sum(state(r) == "library" for r in rows)
    print(f"skills: {len(rows)} ({sum(state(r) == 'ON' for r in rows)} switched on, {lib} in a repo library)")
    if dump:  # the catalogue a reader judges (descriptions capped at 400 chars), and the paths kept apart to save tokens
        tidy = lambda s: str(s).replace("\t", " ").replace("\n", " ")
        rows.sort(key=lambda r: (r["where"], r["name"]))
        dump.write_text("name\tstate\twhere\tdescription\n" + "".join(
            f"{tidy(r['name'])}\t{state(r)}\t{tidy(r['where'])}\t{tidy(r['desc'])[:400]}\n"
            for r in rows), encoding="utf-8")
        paths = dump.with_name(dump.stem + "_paths.tsv")
        paths.write_text("".join(f"{tidy(r['name'])}\t{r['path']}\n" for r in rows), encoding="utf-8")
        print(f"catalogue written: {dump} ({dump.stat().st_size // 1024} KB); SKILL.md paths: {paths}")
        return
    if not words:
        sys.exit("give keywords for the job, e.g.: gaussian splat 4d video windows")
    ranked = sorted(((score(r, words), r) for r in rows), key=lambda x: -x[0])
    hits = [(s, r) for s, r in ranked if s > 0 or show_all][: top or 30]
    for s, r in hits:
        print(f"{s:3d}  {state(r):7}  {r['name']}  [{r['where']}]\n      {r['desc'][:220]}\n      {r['path']}")
    if not hits:
        print("no installed skill matches these keywords")


if __name__ == "__main__":
    main()
