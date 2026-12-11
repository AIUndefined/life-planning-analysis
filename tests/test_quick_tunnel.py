import io
import unittest
from unittest.mock import patch
from scripts.quick_tunnel import health


class ReadinessTests(unittest.TestCase):
    def test_dns_failure_never_uses_alternative_resolver_to_claim_ready(self):
        with patch('scripts.quick_tunnel.urllib.request.urlopen', side_effect=OSError('DNS unresolved')), patch('scripts.quick_tunnel.subprocess.run') as fallback:
            self.assertFalse(health('https://example.trycloudflare.com'))
            fallback.assert_not_called()

    def test_cloudflare_error_is_not_app_readiness(self):
        response = io.StringIO('{"status":"ok","app":"other"}')
        response.status = 200
        with patch('scripts.quick_tunnel.urllib.request.urlopen', return_value=response):
            self.assertFalse(health('https://example.trycloudflare.com'))

    def test_public_app_health_is_ready(self):
        response = io.StringIO('{"status":"ok","app":"tempo"}')
        response.status = 200
        with patch('scripts.quick_tunnel.urllib.request.urlopen', return_value=response):
            self.assertTrue(health('https://example.trycloudflare.com'))
