package tests

import (
	"regexp"
	"strings"
	"testing"

	"github.com/guardian-intelligence/guardian/src/infrastructure/imageset"
)

// The imageops ImageUpdateAutomation only rewrites pin markers under its
// update.path, so a manifest tree outside it silently stops receiving bumps.
func TestManifestTreesCoveredByImageAutomation(t *testing.T) {
	autoPath := runfilePath("src/infrastructure/deployments/guardian/imageops/imageupdateautomation.yaml")
	auto := readText(t, autoPath)
	m := regexp.MustCompile(`path:\s*\./(\S+)`).FindStringSubmatch(auto)
	if m == nil {
		t.Fatalf("%s does not declare a ./-relative update path", autoPath)
	}
	updatePath := m[1]

	for _, tree := range imageset.ManifestTrees {
		if tree != updatePath && !strings.HasPrefix(tree, updatePath+"/") {
			t.Errorf("manifest tree %s is outside the image automation update path %s; its pin markers would never move", tree, updatePath)
		}
	}
}
