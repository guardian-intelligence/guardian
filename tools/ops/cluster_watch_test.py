import importlib.machinery
import importlib.util
import os
from pathlib import Path
import unittest


def load_cluster_watch():
    runfiles = os.environ.get("TEST_SRCDIR")
    workspace = os.environ.get("TEST_WORKSPACE")
    if runfiles and workspace:
        path = Path(runfiles) / workspace / "tools/ops/cluster-watch"
    else:
        path = Path(__file__).with_name("cluster-watch")
    loader = importlib.machinery.SourceFileLoader("cluster_watch", str(path))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


cluster_watch = load_cluster_watch()


def condition(condition_type, status, reason="Reconciled"):
    return {
        "type": condition_type,
        "status": status,
        "reason": reason,
        "message": "",
    }


def resource(name, namespace="test", **values):
    obj = {"metadata": {"name": name, "namespace": namespace}}
    obj.update(values)
    return obj


def fake_get(objects):
    def get_json(args):
        return {"items": objects.get(args[1], [])}
    return get_json


class ClusterWatchStatusTest(unittest.TestCase):
    def test_converged_rollouts_are_healthy(self):
        objects = {
            "kustomizations.kustomize.toolkit.fluxcd.io": [resource(
                "guardian-system",
                spec={"sourceRef": {"name": "guardian"}},
                status={
                    "conditions": [condition("Ready", "True")],
                    "lastAppliedRevision": "main@sha1:abc123",
                },
            )],
            "helmreleases.helm.toolkit.fluxcd.io": [resource(
                "flagger", status={"conditions": [condition("Ready", "True")]},
            )],
            "canaries.flagger.app": [resource(
                "company-site", status={"phase": "Succeeded"},
            )],
        }

        findings = cluster_watch.collect_status(
            "abc123", fake_get(objects),
        )

        self.assertEqual([], findings)

    def test_revision_and_canary_block_convergence(self):
        objects = {
            "kustomizations.kustomize.toolkit.fluxcd.io": [resource(
                "guardian-system",
                spec={"sourceRef": {"name": "guardian"}},
                status={
                    "conditions": [condition("Ready", "True")],
                    "lastAppliedRevision": "main@sha1:old",
                },
            )],
            "helmreleases.helm.toolkit.fluxcd.io": [],
            "canaries.flagger.app": [resource(
                "company-site", status={"phase": "Failed"},
            )],
        }

        findings = cluster_watch.collect_status(
            "new", fake_get(objects),
        )

        self.assertEqual(
            {"RevisionPending", "Failed"},
            {item["reason"] for item in findings},
        )

    def test_observed_revision_stays_satisfied_after_main_advances(self):
        kustomization = resource(
            "guardian-system",
            spec={"sourceRef": {"name": "guardian"}},
            status={
                "conditions": [condition("Ready", "False", "Progressing")],
                "lastAppliedRevision": "main@sha1:requested",
            },
        )
        objects = {
            "kustomizations.kustomize.toolkit.fluxcd.io": [kustomization],
            "helmreleases.helm.toolkit.fluxcd.io": [],
            "canaries.flagger.app": [],
        }
        reached = set()

        first = cluster_watch.collect_status(
            "requested", fake_get(objects), reached,
        )
        self.assertEqual({"Progressing"}, {item["reason"] for item in first})
        self.assertEqual({"test/guardian-system"}, reached)

        kustomization["status"] = {
            "conditions": [condition("Ready", "True")],
            "lastAppliedRevision": "main@sha1:newer",
        }
        second = cluster_watch.collect_status(
            "requested", fake_get(objects), reached,
        )
        self.assertEqual([], second)


if __name__ == "__main__":
    unittest.main()
