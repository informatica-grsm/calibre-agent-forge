#!/usr/bin/env python3
"""Configure the Calibre MCP in the shared Codex user configuration."""

import argparse
import getpass
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
from urllib.parse import urlsplit
import warnings

if sys.version_info >= (3, 11):
    import tomllib


BEGIN = "# BEGIN Calibre MCP installer (managed)"
END = "# END Calibre MCP installer (managed)"
MANAGED = re.compile(rf"^{re.escape(BEGIN)}\r?\n.*?^{re.escape(END)}(?=\r?$)", re.M | re.S)


class SetupError(Exception):
    """An installation refusal safe to display without disclosing credentials."""


def validate_url(value):
    try:
        url = urlsplit(value)
        if (url.hostname and url.port != 0 and not url.username and not url.password
                and "@" not in url.netloc and not url.query and not url.fragment
                and not re.search(r"[\x00-\x20\x7f\\]", value)
                and (url.scheme == "https" or (url.scheme == "http"
                     and url.hostname in {"localhost", "127.0.0.1", "::1"}))):
            return
    except ValueError:
        pass
    raise SetupError("Use an HTTPS MCP endpoint, or HTTP on loopback for local development.")


def parse(text):
    try:
        return tomllib.loads(text)
    except (ValueError, RecursionError):
        raise SetupError("config.toml is not valid TOML.") from None


def without_calibre(settings):
    copy = settings.copy()
    if "mcp_servers" in copy:
        servers = copy.pop("mcp_servers").copy()
        servers.pop("calibre", None)
        if servers:
            copy["mcp_servers"] = servers
    return copy


def update_config(original, url, token):
    try:
        text = original.decode("utf-8")
    except UnicodeError:
        raise SetupError("config.toml is not UTF-8.") from None

    before = parse(text)
    servers = before.get("mcp_servers", {})
    if not isinstance(servers, dict):
        raise SetupError("mcp_servers is not a TOML table.")
    target = {"url": url, "http_headers": {"Authorization": f"Bearer {token}"}}
    block = "\n".join([
        BEGIN, "[mcp_servers.calibre]", f"url = {json.dumps(url, ensure_ascii=False)}",
        f"http_headers = {{ Authorization = {json.dumps('Bearer ' + token)} }}", END,
    ])
    newline = "\r\n" if "\r\n" in text else "\n"
    block = block.replace("\n", newline)

    if "calibre" in servers:
        matches = list(MANAGED.finditer(text))
        if len(matches) != 1:
            raise SetupError("Calibre is already configured manually. Use the manual guide to update it.")
        match = matches[0]
        existing = servers["calibre"]
        if (not isinstance(existing, dict) or set(existing) != set(target)
                or not isinstance(existing["http_headers"], dict)
                or set(existing["http_headers"]) != {"Authorization"}
                or parse(match[0]) != {"mcp_servers": {"calibre": existing}}):
            raise SetupError("The installer block was modified. Use the manual guide to update it.")
        if existing == target:
            return original
        updated = text[:match.start()] + block + text[match.end():]
    else:
        if BEGIN in text or END in text:
            raise SetupError("The installer markers are inconsistent. Use the manual guide to fix them.")
        updated = text + (newline * 2 if text else "") + block + newline

    after = parse(updated)
    if after.get("mcp_servers", {}).get("calibre") != target or without_calibre(before) != without_calibre(after):
        raise SetupError("The update would change other Codex settings.")
    return updated.encode("utf-8")


def read_config(path):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
            or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise SetupError("config.toml is not an ordinary file. Update it manually.")
    return path.read_bytes()


def replace_config(source, target):
    if os.name != "nt":
        os.replace(source, target)
        return

    # Unlike a plain rename, ReplaceFileW preserves the destination's Windows ACL.
    import ctypes
    from ctypes import wintypes

    replace_file = ctypes.WinDLL("kernel32", use_last_error=True).ReplaceFileW
    replace_file.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.LPCWSTR,
                             wintypes.DWORD, wintypes.LPVOID, wintypes.LPVOID]
    replace_file.restype = wintypes.BOOL
    if not replace_file(str(target), str(source), None, 0, None, None):
        raise ctypes.WinError(ctypes.get_last_error())


def install(path, url, token):
    original = read_config(path)
    updated = update_config(original or b"", url, token)
    if updated == original:
        return
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    lock = path.with_name(".calibre-mcp-setup.lock")
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        raise SetupError("Another setup is running, or a previous setup was interrupted.") from None
    try:
        os.close(fd)
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".calibre-mcp-", delete=False) as tmp:
            tmp_path = Path(tmp.name)
            try:
                tmp.write(updated)
                tmp.flush()
                os.fsync(tmp.fileno())
                tmp.close()
                if read_config(path) != original:
                    raise SetupError("config.toml changed during setup. Close Codex and try again.")
                if original is None:
                    os.link(tmp_path, path)  # Create without overwriting a newly appeared file.
                else:
                    replace_config(tmp_path, path)
            finally:
                tmp.close()
                tmp_path.unlink(missing_ok=True)
    finally:
        lock.unlink()


def main(argv=None):
    if sys.version_info < (3, 11):
        print("Python 3.11 or later is required.", file=sys.stderr)
        return 1
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="Your Calibre MCP endpoint (not your token).")
    args = parser.parse_args(argv)
    try:
        validate_url(args.url)
        if not sys.stdin.isatty():
            raise SetupError("Run this command from an interactive terminal to enter the token privately.")
        home = Path(os.environ["CODEX_HOME"]).expanduser() if os.environ.get("CODEX_HOME") else Path.home() / ".codex"
        print("The token will be stored in plain text in the local Codex config. Do not share the file.")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            token = getpass.getpass("Calibre token (hidden): ").strip()
        if not re.fullmatch(r"kbn_[A-Za-z0-9_-]+", token) or token == "kbn_TU_TOKEN":
            raise SetupError("Enter a valid Calibre token, not the example placeholder.")
        install(home.resolve() / "config.toml", args.url, token)
    except SetupError as error:
        print(f"Setup stopped; config.toml was left unchanged. {error}", file=sys.stderr)
        return 1
    except (getpass.GetPassWarning, EOFError, KeyboardInterrupt):
        print("Setup stopped; masked input was unavailable or cancelled.", file=sys.stderr)
        return 1
    except (OSError, RuntimeError):
        print("Setup could not access or save config.toml. Check the file and its permissions before retrying.", file=sys.stderr)
        return 1
    print("Calibre added to Codex. Reopen Codex and ask it to run Calibre whoami.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
