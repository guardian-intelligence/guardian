Keep GitHub Actions limited to these two workflows.

- `images.yml` publishes changed images on pushes to main. Keep the
  main-only publish condition and exclude promotion commits from triggers.
  Flux picks up the published digests and commits the pins.
- `build-and-test.yml` runs on demand. Use `gh workflow run build-and-test.yml`
  for a full Bazel build and test, adding `-f verify_pins=true` to fetch and
  unpack the tool archives. Keep this workflow manual and out of required
  status checks. Add new tests to the Bazel graph.

Treat code from an arbitrary ref as untrusted. Keep manual checks read-only,
without cluster or registry credentials, and save caches only on main.
Never use `pull_request_target` to run a PR head. Only the main push
publisher needs package write access.

Schedulers, previews, promotion and cluster administration run in-cluster.
