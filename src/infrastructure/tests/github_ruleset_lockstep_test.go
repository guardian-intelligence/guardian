package tests

import (
	"regexp"
	"testing"
)

func TestMainRulesetRequiresIndependentReviewedPullRequest(t *testing.T) {
	const path = "src/infrastructure/bootstrap/guardian-github/main.tf"
	ruleset := readText(t, runfilePath(path))

	for _, want := range []string{
		`pull_request\s*\{`,
		`required_approving_review_count\s*=\s*1`,
		`require_last_push_approval\s*=\s*true`,
		`dismiss_stale_reviews_on_push\s*=\s*true`,
		`required_review_thread_resolution\s*=\s*true`,
	} {
		if !regexp.MustCompile(want).MatchString(ruleset) {
			t.Fatalf("%s does not match %q", path, want)
		}
	}

	for _, want := range []string{
		"actor_id    = local.promotions_app_id",
		`actor_type  = "Integration"`,
		`bypass_mode = "always"`,
	} {
		assertTextContains(t, ruleset, want, path)
	}
}

func TestBuildAndTestIsOnDemand(t *testing.T) {
	const path = "src/infrastructure/bootstrap/guardian-github/main.tf"
	// Requiring a check that never runs automatically would block every PR.
	assertTextNotContains(t, readText(t, runfilePath(path)), "required_status_checks", path)

	workflow := singleYAMLDoc(t, runfilePath(".github/workflows/build-and-test.yml"))
	triggers := nestedMap(t, workflow, "on")
	if _, ok := triggers["workflow_dispatch"]; !ok || len(triggers) != 1 {
		t.Fatalf("build-and-test must run only on workflow_dispatch, got %v", triggers)
	}
}
