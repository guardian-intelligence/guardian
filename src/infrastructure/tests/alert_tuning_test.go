package tests

import (
	"strings"
	"testing"
)

func TestPGMetricsAbsentRequiresCurrentCNPGInstance(t *testing.T) {
	path := runfilePath("src/infrastructure/deployments/alerting/postgres-alerts.yaml")
	ruleSet := singleYAMLDoc(t, path)
	groups := sliceValue(nestedValue(t, ruleSet, "spec", "groups"))
	var absentRule map[string]interface{}
	for _, rawGroup := range groups {
		for _, rawRule := range sliceValue(mapValue(rawGroup)["rules"]) {
			rule := mapValue(rawRule)
			if rule["alert"] == "PGMetricsAbsent" {
				absentRule = rule
			}
		}
	}
	if absentRule == nil {
		t.Fatal("PGMetricsAbsent rule is missing")
	}
	expr := stringValue(absentRule["expr"])
	for _, want := range []string{
		"offset 1h",
		"and on (namespace, job)",
		"label_join(",
		`kube_pod_labels{label_cnpg_io_pod_role="instance"}`,
	} {
		if !strings.Contains(expr, want) {
			t.Fatalf("PGMetricsAbsent expression is missing %q: %s", want, expr)
		}
	}
}

// PGReplicationSlotWALRetained pages at 2GiB on the premise that every
// instance invalidates a slot at 4GiB. An instance without the cap lets one
// unreachable replica fill the volume of every surviving member.
func TestPostgresInstancesCarryTheOperationalStamp(t *testing.T) {
	stamp := map[string]string{
		"statement_timeout":                   "120s",
		"idle_in_transaction_session_timeout": "300s",
		"lock_timeout":                        "10s",
		"archive_timeout":                     "300s",
		"max_slot_wal_keep_size":              "4GB",
	}
	instances := map[string]string{
		"src/company/deploy/cms/postgres.yaml":                            "products",
		"src/infrastructure/deployments/authorization/data/postgres.yaml": "spicedb",
		"src/infrastructure/deployments/iam/prod/postgres.yaml":           "keycloak",
	}
	for path, name := range instances {
		postgres := findDoc(t, yamlDocs(t, runfilePath(path)), "Postgres", name)
		parameters := nestedMap(t, postgres, "spec", "postgresql", "parameters")
		for parameter, want := range stamp {
			if got := stringValue(parameters[parameter]); got != want {
				t.Errorf("%s: Postgres %s sets %s = %q, want %q", path, name, parameter, got, want)
			}
		}
	}
}
