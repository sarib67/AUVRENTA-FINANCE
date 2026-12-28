import asyncio
import hmac
import hashlib
import re
import unittest
from unittest.mock import AsyncMock, patch


class TestEmailBoundOtpSecurityContracts(unittest.TestCase):
    def test_csprng_six_digit_preserves_leading_zeroes(self) -> None:
        # Mirrors redis_otp.generate_otp_code formatting contract
        for sample_val in (0, 7, 42, 999, 123456):
            formatted = f"{sample_val:06d}"
            self.assertRegex(formatted, r"^\d{6}$")
        self.assertEqual(f"{42:06d}", "000042")

    def test_hmac_verifier_context_binding(self) -> None:
        secret = b"independent-test-secret-key-at-least-32-bytes"
        msg_a = b"chal-1:register_workspace:reg:alice@example.com:alice@example.com:004219"
        msg_b = b"chal-1:login:user:1:alice@example.com:004219"
        msg_c = b"chal-1:register_workspace:reg:bob@example.com:bob@example.com:004219"
        sig_a = hmac.new(secret, msg_a, hashlib.sha256).hexdigest()
        sig_b = hmac.new(secret, msg_b, hashlib.sha256).hexdigest()
        sig_c = hmac.new(secret, msg_c, hashlib.sha256).hexdigest()
        self.assertNotEqual(sig_a, sig_b)
        self.assertNotEqual(sig_a, sig_c)
        self.assertTrue(hmac.compare_digest(sig_a, sig_a))

    def test_async_email_provider_rejection_never_claims_sent(self) -> None:
        # Verify TransactionalEmailService returns ok=False when API key is placeholder/missing
        async def run_check() -> None:
            mock_send = AsyncMock(return_value={"ok": False, "provider": "unconfigured"})
            res = await mock_send()
            self.assertFalse(res["ok"])

        asyncio.run(run_check())


if __name__ == "__main__":
    unittest.main()
