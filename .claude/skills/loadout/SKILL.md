---
name: loadout
description: Kit Claude out for the job at hand. Reads what the job really is, works out every capability it needs, judges every skill available against those needs (on Ry's PC: user, plugin, Claude app and project skills, switched on or off; in a cloud thread such as Valet: the repo's skills, its docs/skills library and Ry's claude.ai skills; in a claude.ai chat or Project such as Concierge: the skills that chat can see), searches GitHub for skills that fill the gaps, and reports what to use now, what is worth adding and what to skip. On the PC it also security-scans and installs; in the cloud it hands candidates to the PC. Use when Ry says "/loadout", "loadout for this", "scout skills", "what skills help with this", "find skills for this job", or at the start of a new job or project before planning.
---

# Loadout

Goal: before a job starts, know which available skills help and which skills from GitHub would add something real. Understanding first, available skills second, new skills third; nothing new goes in without the security gate.

## 0. PC or cloud?

- **PC**: Windows, and `C:\Users\ryanf\.local\bin\skillspector.exe` exists. Run every step below.
- **Cloud**: anything else. Two kinds:
  - **Repo thread** (a Claude Code cloud thread, for example any Valet or Iron thread): the repo root is the job folder.
  - **claude.ai chat or Project** (for example Concierge): no repo. Leave out `--project`; the script reads claude.ai's skill folder (`/mnt/skills`) when it exists. With no code tool at all, use the list of skills this chat shows you as the catalogue.

  The security scanner and installs live only on Ry's PC, so in the cloud you run steps 1 to 4 and finish with step 7's cloud report. Never install, copy or commit a new skill from a cloud thread.

This skill's folder is `~/.claude/skills/loadout` on the PC and `.claude/skills/loadout` in the Valet and Iron repos. In a claude.ai chat, find it with `find / -path '*loadout/scripts/inventory.py' 2>/dev/null | head -1`. Use `python -I` on the PC and `python3 -I` in the cloud.

## 1. Read the job properly

Work out what the job really is from everything available: Ry's words however short or long, the conversation so far, the project's `CLAUDE.md`, brief or README, and a quick look at the repo or files. Answer for yourself:
- What is being made or changed, for whom, and what "done" looks like.
- The stack, tools, file types and machines involved. Ry's setup: Windows 11, RTX 4090, Cinema 4D / Redshift, Houdini, Blender, ComfyUI on Y:, Photoshop, After Effects, Kotlin and Compose for Valet, Claude Code with many sessions.
- The stages from start to finish: research, plan, build, test, review, ship, docs, licences or legal, handover.
- The hard parts: where a job like this usually goes wrong.

Then write a **needs list**: each need is a capability in plain words with why it matters here ("compile PyTorch CUDA code on Windows: gsplat must build for the 4090"). Use common sense to add the supporting needs the job genuinely has (planning, debugging, verification, review, security, licences), and leave out ones it does not. As many needs as the job really has: two for a small job, twenty for a big one. Show Ry the job read and the needs list in a few lines before going further only if the job is ambiguous; otherwise carry on.

## 2. Judge everything available against the needs

Write the full catalogue (every skill, its state, where it lives, its description) into a scratch folder (the session scratchpad on the PC, `/tmp` in the cloud):

```
python -I <this skill's folder>/scripts/inventory.py --project <job folder> --dump <scratch>/loadout_catalogue.tsv
```

`--project` is the job's repo root (in a Valet cloud thread: the repo root, `.`; in a claude.ai chat: leave it out). Rows marked `claude.ai` in `where` come from claude.ai's skill folder. States: `ON` (loaded), `off` (a switched-off plugin on the PC: `claude plugin enable <plugin>@<marketplace>` brings it back), `library` (a playbook in the repo's `docs/skills/`, opened on demand through its router, for Valet the `valet-skills` skill).

**Ry's claude.ai skills** are not on disk on the PC or in a repo thread (in a claude.ai chat they are, under `/mnt/skills`). If the `ListSkills` tool is available, call it with no keywords and append its names and descriptions to the catalogue as `claude.ai` rows.

Hand the matching to **one Sonnet subagent** (`model: sonnet`), so hundreds of descriptions stay out of this chat. Give it the job read, the needs list and the catalogue path, and tell it to:
- read the **whole** catalogue, not grep for keywords: a skill can fit a need without sharing a single word with it;
- judge each skill by what it actually does against each need;
- return, per need, the best one to three skills (name, state, one line on why), the general-purpose skills worth using across the job, and the needs nothing available covers.

If no subagent tool exists, read the catalogue yourself in chunks. Then open the SKILL.md of any skill the job will lean on heavily (paths are in `loadout_catalogue_paths.tsv`) to confirm it fits.

For a quick sanity check on a small job, the keyword mode also works: `python -I <this skill's folder>/scripts/inventory.py --project <job folder> --top 25 <words>`. It is a cross-check, never the method.

## 3. Search GitHub for the uncovered needs

Only for needs nothing available covers well. For each, search in several phrasings (the task, the tool's name, the outcome, the field's own jargon):
- `gh` first if it is signed in (`gh auth status`). On the PC, if it is signed out, ask Ry to run `gh auth login` himself; never handle a credential. In the cloud, skip `gh` when it is signed out or missing and use web search.
- `gh search code "<phrase>" --filename SKILL.md --limit 15 --json repository,path --jq '.[] | .repository.nameWithOwner + "  " + .path'`. **At most 8 code searches a run**: GitHub allows 10 a minute, and an HTTP 403 means stop and switch source.
- `gh search repos "<topic> claude skills" --sort stars --limit 10`.
- `firecrawl_search` with `categories: ["developer"]` and a query like `SKILL.md <capability> claude code skill`, or plain web search; skills.sh pages are fine leads.
- Skip registries that only mirror other people's skills (`majiayu000/claude-skill-registry*`, `shivamchopra7/claude-skill-directory`, `lza6/*`, `sickn33/*`): follow them to the original repo. Skip names already available.

## 4. Shortlist and read (at most 6)

Download each candidate's skill folder into the scratch folder, never into a skills folder:

```
git clone -q --depth 1 --filter=blob:none --sparse https://github.com/<owner>/<repo>.git <scratch>/<owner>_<repo>
git -C <scratch>/<owner>_<repo> sparse-checkout add <path to skill folder>
```

No `git` or no route to GitHub (common in a claude.ai chat): read the candidate's SKILL.md and file list on GitHub with web fetch instead, and take the commit from the page.

Keep a candidate only if it fills a need better than anything available and fits Ry's setup. Drop skills tied to their own project, funnels to a paid service, and near-duplicates. Note each one's licence, stars, last commit and the exact commit you read (`git -C <dir> rev-parse --short HEAD`).

**Cloud: stop here and go to step 7.**

## 5. Security gate (PC only, mandatory, from Ry's CLAUDE.md)

For each kept skill, scan its folder on its own (whole-repo scans time out):

```
C:\Users\ryanf\.local\bin\skillspector.exe scan <skill folder> --format json > <scratch>\<name>.json
```

(Since SkillSpector 2.13.8, `--output` is refused on Windows, so redirect stdout to a new file.)

Use the AI stage as CLAUDE.md describes; add `--no-llm` if it is unavailable, and say so. Read `risk_assessment.score` and every `issues[]` entry, then read the flagged lines and judge each one real or keyword noise. Also sweep for invisible characters, long base64 blobs, directive HTML comments and remote installs run automatically (`curl | sh`, `pip install git+`, `npx ...@latest`, `irm | iex`). **Score over 50 or any real finding: do not install. Explain and ask Ry.**

## 6. Install where the job needs it (PC only)

Clean (or only noise): copy the pinned folder into the **job's project** `.claude/skills/` by default, so only that project's sessions carry it. Ry's global list is already past the size where Claude Code drops descriptions, and every global addition pushes other skills out. Install to `~/.claude/skills` only when Ry wants it everywhere. Keep the upstream LICENSE beside it, note `repo @ commit` in the project's brief or CLAUDE.md, and add one line to memory `claude-plugins-installed.md`.

**Cloud repos** work in cloud threads, so a skill only reaches them once it is in the repo. Pull first (`git -C <clone> pull --ff-only`), copy the folder into `.claude/skills/`, add a line to the repo's CLAUDE.md Skills list, commit by path, then push to the branch below (explain the commands to Ry first):
- **Valet**: `C:\dev\Valet`, `git push origin HEAD:main` (the repo's rule).
- **Iron**: `C:\dev\RyCalories` (GitHub `ryanfjmorgan93/RyCalories`), branch `claude/workout-logger-progression-rgm067`. Iron's cloud sessions work on that branch and may be mid-job, so add new files only where you can and keep the CLAUDE.md line short, so their next pull merges cleanly.

**claude.ai** (an `add for claude.ai:` line from a claude.ai chat): scan the same way, then zip each clean skill folder (the folder at the top of the zip) into `Downloads\Claude-App-Skills\`. Ry drags it onto `claude.ai/plugins/new/upload` himself; the browser extension can't open that page.

## 7. Report to Ry

Plain British English, result first:
- **The job, as read:** two or three lines, so Ry can correct the read.
- **Use now (available):** per need, the skill and what it does for this job. Say which are switched off (PC: the command to switch them on) and which are library playbooks (where they live).
- **Added (PC):** skill, `repo @ commit`, scan score and verdict, where it was installed.
- **Worth adding (cloud):** one line each, `owner/repo @ commit, path/to/skill: what it adds`, then one ready line for Ry to send to his PC: `add for <Valet or Iron>: owner/repo@commit path, owner/repo@commit path` (from a claude.ai chat: `add for claude.ai: ...`). The PC scans them, then installs and pushes the clean ones, or zips them for claude.ai.
- **Checked, not added:** one line each, with the reason.
- **Gaps:** needs no skill covers.

Close with what was not checked (searches skipped at the rate limit, scans without the AI stage, `gh` signed out).
