import contextlib
import hashlib
import importlib.util
import io
import os
from pathlib import Path
import tempfile
import tomllib
import unittest
from unittest.mock import patch
import warnings


SCRIPT = Path(__file__).resolve().parents[1] / "public/calibre-codex-setup.py"
URL = "https://example.com/api/mcp"
TOKEN = "kbn_example_token"


class InstallerTest(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location("calibre_setup", SCRIPT)
        self.installer = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.installer)
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.home = Path(scratch.name) / "codex-home"
        self.config = self.home / "config.toml"

    def run_installer(self, url=URL, token=TOKEN, terminal=True):
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch.dict(os.environ, {"CODEX_HOME": str(self.home)}), \
             patch.object(self.installer.sys.stdin, "isatty", return_value=terminal), \
             patch.object(self.installer.getpass, "getpass", return_value=token), \
             contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            result = self.installer.main(["--url", url])
        response = stdout.getvalue() + stderr.getvalue()
        self.assertNotIn(TOKEN, response)
        return result, response

    def seed(self, original):
        self.home.mkdir()
        self.config.write_bytes(original)

    def test_creates_shared_config_and_reruns_without_duplicates(self):
        status, output = self.run_installer()
        self.assertEqual(status, 0, output)
        result = self.config.read_bytes()
        self.assertEqual(tomllib.loads(result.decode())["mcp_servers"]["calibre"], {
            "url": URL, "http_headers": {"Authorization": f"Bearer {TOKEN}"},
        })
        self.assertIn("whoami", output)
        if os.name != "nt":
            self.assertEqual(self.config.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.run_installer()[0], 0)
        self.assertEqual(self.config.read_bytes(), result)
        self.assertEqual(list(self.home.iterdir()), [self.config])

    def test_preserves_existing_settings_and_rotates_a_managed_token(self):
        original = b'# Keep this comment\r\nmodel = "example"\r\n[mcp_servers.other]\r\ncommand = "example"\r\n'
        self.seed(original)
        status, output = self.run_installer()
        self.assertEqual(status, 0, output)
        self.assertTrue(self.config.read_bytes().startswith(original))
        status, output = self.run_installer(token="kbn_second_token")
        self.assertEqual(status, 0, output)
        after = self.config.read_bytes()
        self.assertTrue(after.startswith(original))
        self.assertNotIn(TOKEN.encode(), after)
        self.assertIn(b"Bearer kbn_second_token", after)
        self.assertEqual(list(self.home.iterdir()), [self.config])

    def test_rejects_unmanaged_or_invalid_config_without_changing_its_hash(self):
        for original in (b'[mcp_servers."calibre"]\ncommand = "existing"\n', b'invalid = [\n'):
            with self.subTest(original=original):
                self.home.mkdir(exist_ok=True)
                self.config.write_bytes(original)
                digest = hashlib.sha256(original).digest()
                status, output = self.run_installer()
                self.assertNotEqual(status, 0, output)
                self.assertIn("unchanged", output)
                self.assertEqual(hashlib.sha256(self.config.read_bytes()).digest(), digest)
                self.assertEqual(list(self.home.iterdir()), [self.config])

    def test_rejects_plain_http_off_loopback_and_noninteractive_input(self):
        self.assertNotEqual(self.run_installer(url="http://example.com/api/mcp")[0], 0)
        self.assertNotEqual(self.run_installer(terminal=False)[0], 0)
        self.assertFalse(self.home.exists())

    def test_refuses_to_echo_when_masking_is_unavailable(self):
        with patch.dict(os.environ, {"CODEX_HOME": str(self.home)}), \
             patch.object(self.installer.sys.stdin, "isatty", return_value=True), \
             patch.object(self.installer.getpass, "getpass", side_effect=lambda *_: warnings.warn(
                 "No secure input", self.installer.getpass.GetPassWarning,
             )), contextlib.redirect_stderr(io.StringIO()):
            self.assertNotEqual(self.installer.main(["--url", URL]), 0)
        self.assertFalse(self.home.exists())


if __name__ == "__main__":
    unittest.main()
