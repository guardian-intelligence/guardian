# Independent hosting. Keep these records outside the proxied Anveio tunnel.
resource "cloudflare_dns_record" "anveio_afterform" {
  zone_id = data.cloudflare_zone.anveio_com.id
  name    = "afterform.anveio.com"
  type    = "CNAME"
  content = "custom-domains.chatgpt.site"
  ttl     = 1
  proxied = false
  comment = "Afterform custom hostname"
}

resource "cloudflare_dns_record" "anveio_afterform_validation_1" {
  zone_id = data.cloudflare_zone.anveio_com.id
  name    = "_openai-site-verification.afterform.anveio.com"
  type    = "TXT"
  content = "\"openai-site-verification=WfBCvFCx64O4mSNBaNlE55Nt0ilA9pVCmr0T7H7ToD8\""
  ttl     = 1
  comment = "Afterform domain validation"
}

resource "cloudflare_dns_record" "anveio_afterform_validation_2" {
  zone_id = data.cloudflare_zone.anveio_com.id
  name    = "_cf-custom-hostname.afterform.anveio.com"
  type    = "TXT"
  content = "\"fb19fb17-9946-4aeb-807a-f173ccfd1fd5\""
  ttl     = 1
  comment = "Afterform domain validation"
}
