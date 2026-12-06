output "required_check" {
  description = "The status check context main's ruleset requires. Must equal the build-and-test job key."
  value       = local.required_check
}
