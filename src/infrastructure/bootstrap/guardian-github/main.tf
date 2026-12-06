# GitHub is a control plane like any other, and until this root existed it was
# the only one edited by hand. On 2026-07-24 a PR renamed every CI check while
# main's ruleset kept requiring the four old contexts; those workflows no
# longer existed, so the contexts could never report and every branch cut after
# the rename sat BLOCKED on checks that would never run. Nothing caught it
# because the failure mode is a *pending* required check, not a red one.
#
# guardian-intelligence holds the product. The digital-guardian-software
# organization held the simulated Postflight customer fleet; Postflight was
# decommissioned on 2026-12-05 and the fleet is forgotten from state below,
# never destroyed (the repositories are retired by their owner).

locals {
  # The context GitHub reports for the repository's only CI gate. For a
  # single-job workflow that is the job key in build-and-test.yml, NOT the
  # workflow name. Renaming that job without changing this literal merge-locks
  # the repository; //src/infrastructure/tests asserts the two stay equal so
  # the rename is caught in CI instead of on the next PR that cannot merge.
  required_check = "build-and-test"

  # guardian-promotions[bot], the App that pushes rendered image pins straight
  # to main. It bypasses the ruleset by design — see the imageops runbook.
  promotions_app_id = 4206397
}

resource "github_repository_ruleset" "guardian_main" {
  name        = "main-protection"
  repository  = "guardian"
  target      = "branch"
  enforcement = "active"

  conditions {
    ref_name {
      include = ["refs/heads/main"]
      exclude = []
    }
  }

  bypass_actors {
    actor_id    = local.promotions_app_id
    actor_type  = "Integration"
    bypass_mode = "always"
  }

  rules {
    deletion         = true
    non_fast_forward = true

    pull_request {
      dismiss_stale_reviews_on_push     = true
      require_last_push_approval        = true
      required_approving_review_count   = 1
      required_review_thread_resolution = true
    }

    required_status_checks {
      strict_required_status_checks_policy = false
      do_not_enforce_on_create             = false

      required_check {
        context = local.required_check
      }
    }
  }
}

# Binding a repository to an App installation is the one write GitHub
# accepts only from an owner-class classic credential; keeping it here
# forced an org-admin PAT onto this whole root. The guardian-promotions ↔
# homebrew-tap binding is owner-UI-managed and recorded in
# docs/github-apps.md, like App installations themselves; the resource is
# forgotten from state, never destroyed — the grant stays live.
removed {
  from = github_app_installation_repository.promotions_homebrew_tap

  lifecycle {
    destroy = false
  }
}

# Postflight decommission (2026-12-05): the Homebrew tap and the simulated
# customer fleet only served Postflight. They are forgotten from state, never
# destroyed — deleting or archiving the repositories is an owner decision made
# outside this root. Once an apply has forgotten them, these blocks, the
# customer provider and var.github_customer_token can go.
removed {
  from = github_repository.homebrew_tap

  lifecycle {
    destroy = false
  }
}

removed {
  from = github_repository.customer_fleet

  lifecycle {
    destroy = false
  }
}
