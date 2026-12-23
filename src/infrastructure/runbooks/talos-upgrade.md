# Talos and Kubernetes upgrade

Flux never touches the node OS. The pin PR starts this runbook and merging it is the last step, so Git never claims a version the cluster does not run. Upgrade Talos on every node first, then Kubernetes: each Talos release supports a fixed range of Kubernetes versions.

`ash-water` is the only control-plane node and runs the public sites, OpenBao, and both access tunnels. Rebooting it is a full outage, and nothing in-cluster can report on it until it is back.

## 1. Before you start

- **Have a console open.** Get working Latitude out-of-band access to the node before rebooting `ash-water`. Without it a failed boot can only be waited out.
- **Talos API access** needs the custody `talosconfig` (`custody.md`). Restore only that file, onto a RAM disk, and detach the disk afterwards.
- **Release notes** for every minor being crossed. Check that the new image's Secure Boot certificate and PCR signing key match `secureboot-assets.yaml`: the disks on `ash-water` unlock only through its TPM, with no recovery key.
- **Kernel modules.** Talos 1.14 and later need `drbd_transport_tcp` in `machine.kernel.modules` before the node reboots, or LINSTOR has no transport.
- **Backup.** `kubectl -n tenant-root create job --from=cronjob/talos-backup talos-backup-pre-upgrade`, and wait for its upload line.
- **Quiet window.** No Helm upgrade or CDI import in flight, and no OpenTofu run due.

## 2. Talos, one node at a time, `ash-worker0` first

Use the digest-only reference. A `tag@digest` reference fails with "not found in containerd store".

```sh
talosctl -n <node> upgrade --image factory.talos.dev/metal-installer-secureboot/<schematic>@sha256:<digest>
```

The same digest serves both nodes, although `ash-worker0` runs without Secure Boot.

### The LINSTOR volume cannot be closed at shutdown

LVM and DRBD hold the encrypted `r-guardian-data` volume open, so `teardownLifecycle` waits out its 5-minute limit (siderolabs/talos#15040). What happens next depends on the version the node is running **before** the reboot:

- **1.13:** the failed teardown counts as a failed upgrade. Talos switches the boot entry back and the node returns on the old version. The new version never boots, so do not go looking for a boot failure.
- **1.14 and later:** the source no longer switches the boot entry back. Expect the 5 minutes. Not yet exercised here.

A forced reboot (`upgrade --no-reboot`, then `reboot --mode force`) skips the teardown and got `ash-water` onto 1.14.8 on 2026-12-23. It also skips stopping pods, so their network interfaces stay behind in Open vSwitch. That boot started with 185 of them; every interface change took seconds, and the public sites were down for 19 minutes although Talos itself was up in one. Prefer the normal reboot unless it is known to revert.

## 3. After each node

```sh
talosctl -n <node> version                 # the new tag, not the old one
talosctl -n <node> get volumestatus        # STATE, EPHEMERAL, r-guardian-data ready
kubectl get nodes
kubectl get pods -A | grep -v -E 'Running|Completed'
kubectl get kustomization -A | grep -v True
```

- Slow pod start with `ovs interface ... is not ready` in the `kube-ovn-cni` log is the backlog above. It drains by itself.
- Flux started before the aggregated Cozystack API caches `no matches for kind`. If a health check repeats that for a healthy object, restart `deployment/flux` in `cozy-fluxcd`.
- Pods killed by the shutdown stay as `Error` or `ContainerStatusUnknown` records. Delete the ones owned by a ReplicaSet or DaemonSet.

## 4. Kubernetes

```sh
talosctl -n 10.8.0.13 upgrade-k8s --endpoint https://127.0.0.1:16443 --from <old> --to <new> \
  --with-docs=false --with-examples=false --dry-run
```

Read the dry run for removed flags and API versions, then run it without `--dry-run`. No node reboots and the sites keep serving.

With one API server, the first step can fail with `context deadline exceeded`: kubelet timed out twice mounting the new pod's volumes and only then started it, about 6 minutes after the change. Wait for `kubectl get --raw /readyz` to pass and run the same command again; it continues where it stopped. Controllers that lost their leader lease restart for a few minutes.

## 5. Verify, then merge the pin PR

- Both nodes report the new Talos and Kubernetes versions.
- `kubectl get hr -A`, `kubectl get kustomization -A`, and `kubectl get clusters.postgresql.cnpg.io -A` are all healthy, and OpenBao is unsealed.
- Alerta is quiet for about 15 minutes.

The pin PR moves the installer image and Kubernetes version in `talm/values.yaml`, `talm/Chart.yaml` and `talm/nodes/`, the CLIs in `tools/multitool.lock.json`, `images.declared.lock`, and the versions named in `docs/cluster-architecture.md`.
