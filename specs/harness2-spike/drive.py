"""Spike driver: run harness2's real workflow with the toy adapter, then its real judge path.

Run with PYTHONPATH pointing at the harness2 clone and this directory. No model, no network.
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from harness2.cli import judge as CJ
from harness2.core import judge as J
from harness2.core.schedule import mode_token, run_domain

from toy_triage import ToyProposer, ToyTriageAdapter

ROOT = Path(sys.argv[1]).resolve()
if ROOT.exists():
    shutil.rmtree(ROOT)
results: list[tuple[str, bool]] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append((name, ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  :: ' + detail) if detail else ''}")


adapter = ToyTriageAdapter(ROOT)
proposer = ToyProposer(adapter.spec.channels["proposer"])
k = 2
out = run_domain(
    "triage",
    adapter.tasks(),
    k,
    adapter=adapter,
    prop=proposer,
    runs_root=adapter.spec.runs_root,
    library_root=ROOT / "library" / f"k{k}",
    modes=("agg", "seq"),
)
check("workflow completed all tasks", out["done"] == 3 and out["failed"] == 0, str(out)[:120])
check("score() not called during the workflow", len(adapter.score_calls) == 0,
      f"{len(adapter.score_calls)} calls, {adapter.execute_calls} rollouts")

# Collect selection records the way cli.judge does, one namespace dir per mode.
sels: list[dict] = []
ns_dirs = sorted(p for p in adapter.spec.runs_root.iterdir() if p.is_dir())
for ns in ns_dirs:
    sels += CJ.collect_selections(ns, ("agg", "seq"))
check("selection records found for 3 tasks x 2 modes", len(sels) == 6, f"{len(sels)} records")
check("every selection carries chosen_run_dir",
      all(Path(s.get("chosen_run_dir") or "").is_dir() for s in sels))

# Pass 1: finding-3 -> score returns None; finding-2 -> score raises.
adapter.judge_fault = {"finding-3": "none", "finding-2": "raise"}
adapter.score_calls.clear()
rows1 = J.judge_selections(adapter, sels, parallel=1)
by1 = {(r.task_id, r.mode): r for r in rows1}
check("score() called once per selection, on the chosen run dir only",
      len(adapter.score_calls) == 6
      and {str(p) for p, _ in adapter.score_calls} == {s["chosen_run_dir"] for s in sels})
f3 = by1[("finding-3", "agg")]
check("None from score() is ungraded, not a zero",
      (not f3.graded) and f3.n_passed is None and f3.frac is None and f3.error == "judge returned nothing",
      f"graded={f3.graded} n_passed={f3.n_passed} error={f3.error!r}")
f2 = by1[("finding-2", "agg")]
check("exception in score() is ungraded with the error recorded",
      (not f2.graded) and f2.n_passed is None and f2.error.startswith("RuntimeError"), f2.error)
f1 = by1[("finding-1", "agg")]
check("a healthy judge grades a correct run as 1/1", f1.graded and f1.n_passed == 1 and f1.all_pass)

# Write the cache the way the CLI does (merge into an existing judged.json).
judged = ROOT / "judged.json"
merged1 = CJ._merge(CJ._load_rows(judged), rows1) if judged.exists() else rows1
J.write(merged1, judged)

# Pass 2: now finding-1 fails to judge, finding-3 and finding-2 recover.
adapter.judge_fault = {"finding-1": "none"}
rows2 = J.judge_selections(adapter, sels, parallel=1)
merged2 = CJ._merge(CJ._load_rows(judged), rows2)
J.write(merged2, judged)
by2 = {(r.task_id, r.mode): r for r in merged2}
check("a failed re-judge does not erase an existing graded row",
      by2[("finding-1", "agg")].graded and by2[("finding-1", "agg")].n_passed == 1)
check("rows that failed before are graded after a healthy re-judge",
      by2[("finding-2", "agg")].graded and by2[("finding-3", "agg")].graded)

# Did the optimizer's harness actually change the outcome for the unimported package?
f2g = by2[("finding-2", "agg")]
check("the improved harness is what got scored (finding-2 passes)", f2g.n_passed == 1,
      f"chosen_is_base={f2g.chosen_is_base} label={f2g.label}")
mean = [r.frac for r in merged2 if r.graded]
check("mean score over graded rows is 1.0", bool(mean) and sum(mean) / len(mean) == 1.0,
      f"{len(mean)} graded rows")
print(f"\njudged.json rows: {len(merged2)}; written to {judged}")

failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
