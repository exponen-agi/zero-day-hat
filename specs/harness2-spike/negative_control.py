"""Spike-only negative control: with the optimizer edit disabled, a wrong answer must score a
graded 0/1, and a failed selection must be ungraded, never a zero. Same toy adapter, no model.

Run with PYTHONPATH pointing at the harness2 clone and this directory."""

import sys, shutil
from pathlib import Path
from harness2.cli import judge as CJ
from harness2.core import judge as J
from harness2.core.schedule import run_domain
import toy_triage as T

class NoEdit(T.ToyProposer):
    def call(self, mission, context_dir, label, **kw):
        if not label.startswith(("select.", "experience.")):
            r = T.Reply(label=label, text="<notes>no change</notes>", ok=True, attempts=1,
                        workspace=Path(context_dir) / "harness")
            self._calls.append(r); return r
        if label.startswith("select."):
            cands = sorted((Path(context_dir) / "candidates").glob("*.md"))
            r = T.Reply(label=label, ok=True, attempts=1, workspace=None,
                        text=f"<why>first</why>\n```choice\n{cands[0].stem}\n```")
            self._calls.append(r); return r
        return super().call(mission, context_dir, label, **kw)

root = Path(sys.argv[1]); shutil.rmtree(root, ignore_errors=True)
a = T.ToyTriageAdapter(root); p = NoEdit(a.spec.channels["proposer"])
run_domain("triage", a.tasks(), 2, adapter=a, prop=p, runs_root=a.spec.runs_root,
           library_root=root / "library" / "k2", modes=("agg", "seq"))
sels = []
for ns in sorted(q for q in a.spec.runs_root.iterdir() if q.is_dir()):
    sels += CJ.collect_selections(ns, ("agg", "seq"))
rows = J.judge_selections(a, sels, parallel=1)
for r in sorted(rows, key=lambda r: (r.task_id, r.mode)):
    print(r.task_id, r.mode, "graded" if r.graded else "UNGRADED", f"{r.n_passed}/{r.n_criteria}", r.error)
