"""Build production web layers and run web checks as separate Bazel targets."""

def web_output_layer(name, out, package_cmd, deps = [], data = [], run_tests = True, test_env = ""):
    """Package the Vite output. Full builds also run :web_checks independently."""
    package = native.package_name()
    srcs = [
        ":node_modules",
        ":node_modules/vite-plus",
        ":sources",
        "//:vp_linux_binding",
        "//:vp_node",
        "//:workspace_sources",
    ] + ["//%s:node_modules" % dep for dep in deps] + data

    # Each action gets a scratch tree. Copy declared files in a single pass
    # and give Vite its own writable cache beside the linked dependencies.
    setup = """
set -euo pipefail
execroot="$$(pwd)"
node="$$execroot/$(location //:vp_node)"
app_node_modules="$$execroot/$(BINDIR)/%s/node_modules"
vp="$$app_node_modules/vite-plus/bin/vp"
test -x "$$vp"
export PATH="$$(dirname "$$node"):$${PATH:-/usr/bin:/bin}"
export NODE_OPTIONS="--preserve-symlinks-main $${NODE_OPTIONS:-}"
export NODE_PATH="$$app_node_modules$${NODE_PATH:+:$$NODE_PATH}"
export CI=true
work="$$(mktemp -d)"
trap 'rm -rf "$$work"' EXIT
tar -chf - -- $(locations //:workspace_sources) %s | tar -xf - -C "$$work"
mkdir -p "$$work/node_modules"
for dir in %s; do
  mkdir -p "$$work/$$dir/node_modules"
  find "$$execroot/$(BINDIR)/$$dir/node_modules" -mindepth 1 -maxdepth 1 -exec ln -s {} "$$work/$$dir/node_modules/" \\;
done
cd "$$work/%s"
""" % (package, " ".join(["$(locations %s)" % d for d in data]), " ".join([package] + deps), package)

    tags = ["no-remote", "no-sandbox"]
    native.genrule(
        name = name,
        srcs = srcs,
        outs = [out],
        cmd = setup + '"$$node" "$$vp" build\n' + package_cmd,
        tags = tags,
    )

    # The scratch tree has no .bin links. Invoke the pinned TypeScript
    # compiler directly so PATH cannot select a global tsc.
    checks = '"$$node" "$$app_node_modules/typescript/bin/tsc" -p tsconfig.json\n'
    if run_tests:
        checks += test_env + ' "$$node" "$$vp" test run\n'
    native.genrule(
        name = "web_checks",
        srcs = srcs + [":node_modules/typescript"],
        outs = ["web_checks.stamp"],
        cmd = setup + checks + 'touch "$$execroot/$@"\n',
        tags = tags,
    )
