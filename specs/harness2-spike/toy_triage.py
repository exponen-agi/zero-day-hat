"""Spike-only toy adapter: triage of fake findings, with a score() method.

Lives outside the harness2 clone. Findings use fake EXAMPLE-n IDs. The "agent" is a local Python
script (scripts/triage.py) that the scripted proposer edits, exactly as harness2's own DemoAdapter
does with scripts/summarize.py. Nothing here calls a model or the network.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from harness2 import config
from harness2.core import tree
from harness2.core.proposer import Proposer, Reply
from harness2.core.spec import BenchPrompts, BenchSpec, ChannelSpec
from harness2.substrate.opencode import OpencodeSubstrate

BASE_SCRIPT = """import json
import sys

finding = json.load(open(sys.argv[1]))
disposition = "surface"
print(f"Disposition: {disposition}")
"""

# id -> (finding fields, expected disposition)
FINDINGS = {
    "finding-1": ({"advisory": "EXAMPLE-0001", "package": "left", "imported": True}, "surface"),
    "finding-2": ({"advisory": "EXAMPLE-0002", "package": "right", "imported": False}, "drop"),
    "finding-3": ({"advisory": "EXAMPLE-0003", "package": "up", "imported": False}, "drop"),
}


class ToyTriageAdapter:
    def __init__(self, root: Path):
        self.root = root
        self.substrate = OpencodeSubstrate()
        channel = ChannelSpec("opencode", "local/deterministic")
        self.spec = BenchSpec(
            name="triage-toy",
            runs_root=root / "runs",
            install_mode="workspace_config",
            prompts=BenchPrompts(work="decide whether a vulnerability finding applies"),
            channels={"proposer": channel, "selector": channel},
            leak_globs=("expected.txt",),
        )
        self.score_calls: list[tuple[Path, str]] = []
        self.execute_calls = 0
        # Per-pass behaviour of score(): task_id -> "none" | "raise"
        self.judge_fault: dict[str, str] = {}
        base = {name: "" for name in self.substrate.surface().always_on}
        base["systemprompt.md"] = "Decide the disposition with python scripts/triage.py.\n"
        base["scripts/triage.py"] = BASE_SCRIPT
        tree.write_tree(self.substrate.surface(), base, self.base_harness(), stubs=False)
        for task_id, (fields, _expected) in FINDINGS.items():
            source = self.task_files(task_id)
            source.mkdir(parents=True, exist_ok=True)
            (source / "finding.json").write_text(json.dumps(fields), encoding="utf-8")

    def tasks(self, split: str = "all") -> list[str]:
        return list(FINDINGS)

    def domain_of(self, task_id: str) -> str:
        return "triage"

    def task_prompt(self, task_id: str) -> str:
        return "Read finding.json and print Disposition: surface or Disposition: drop."

    def task_files(self, task_id: str) -> Path:
        return self.root / "sources" / task_id

    def base_harness(self) -> Path:
        return self.root / "base"

    def validate_tree(self, harness: tree.Tree) -> None:
        if "scripts/triage.py" not in harness:
            raise ValueError("The local executor requires scripts/triage.py")

    def execute(
        self, task_id: str, harness_dir: Path | None, run_id: str, *, timeout: int | None = None
    ) -> Path:
        self.execute_calls += 1
        run_dir = self.root / "executions" / run_id
        run_dir.mkdir(parents=True, exist_ok=True)
        script = (harness_dir or self.base_harness()) / "scripts/triage.py"
        result = subprocess.run(
            [sys.executable, str(script), str(self.task_files(task_id) / "finding.json")],
            capture_output=True,
            text=True,
            check=True,
            timeout=timeout or 10,
            env=config.scrub_env(),
        )
        (run_dir / "answer.txt").write_text(result.stdout, encoding="utf-8")
        (run_dir / "trajectory.md").write_text(
            "[ACTION] Run scripts/triage.py on finding.json\n[OBSERVATION]\n" + result.stdout,
            encoding="utf-8",
        )
        return run_dir

    def delivered(self, run_dir: Path) -> bool:
        return (run_dir / "answer.txt").is_file()

    def trajectory(self, run_dir: Path, *, obs_trunc: int) -> str:
        return (run_dir / "trajectory.md").read_text(encoding="utf-8")

    def deliverable_text(self, run_dir: Path) -> str:
        return (run_dir / "answer.txt").read_text(encoding="utf-8")

    def deliverable_files(self, run_dir: Path) -> dict[str, str]:
        return {"answer.txt": self.deliverable_text(run_dir)}

    def score(self, run_dir: Path, task_id: str) -> dict | None:
        self.score_calls.append((Path(run_dir), task_id))
        fault = self.judge_fault.get(task_id)
        if fault == "none":
            return None
        if fault == "raise":
            raise RuntimeError("judge service unavailable")
        expected = FINDINGS[task_id][1]
        got = self.deliverable_text(Path(run_dir)).strip()
        ok = got == f"Disposition: {expected}"
        return {"n_passed": int(ok), "n_criteria": 1, "all_pass": ok}


class ToyProposer(Proposer):
    """Scripted edits and selection. No model service is used."""

    def call(self, mission, context_dir, label, **kwargs) -> Reply:
        context = Path(context_dir)
        workspace = None
        if label.startswith("select."):
            finding = json.loads((context / "source/finding.json").read_text())
            expected = "surface" if finding["imported"] else "drop"
            candidates = sorted((context / "candidates").glob("*.md"))
            chosen = next(
                path.stem for path in candidates if f"Disposition: {expected}" in path.read_text()
            )
            text = f"<why>The disposition matches the import check.</why>\n```choice\n{chosen}\n```"
        elif label.startswith("experience."):
            changed = (context / "harness/scripts/triage.py").read_text() != (
                context / "base_harness/scripts/triage.py"
            ).read_text()
            text = (
                "<edits>\ncomponent: scripts/triage.py\ncandidates: inv1\n"
                "change: drop findings whose package is not imported\n"
                "observed: the probe dropped the finding the base run surfaced\n"
                f"verdict: {'helped' if changed else 'no observed effect'}\n</edits>\n\n"
            ) + (
                "<experience>\ncue: When a finding names a package the code never imports\n"
                "lesson: Drop it in scripts/triage.py instead of surfacing it.\n"
                "evidence: The scripts/triage.py row -- the probe output changed from surface to "
                "drop for the unimported package.\n"
                "confidence: high for this observed contrast\n</experience>"
                if changed
                else "NO_ENTRY"
            )
        else:
            workspace = context / "harness"
            script = workspace / "scripts/triage.py"
            script.write_text(
                script.read_text().replace(
                    'disposition = "surface"',
                    'disposition = "surface" if finding["imported"] else "drop"',
                ),
                encoding="utf-8",
            )
            text = "<notes>Drop findings whose package is not imported.</notes>"
        reply = Reply(label=label, text=text, ok=True, attempts=1, workspace=workspace)
        self._calls.append(reply)
        return reply
