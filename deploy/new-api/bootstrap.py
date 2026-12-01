#!/usr/bin/env python3
"""Initialize a fresh New API instance via its loopback-only setup endpoint."""

import json
from pathlib import Path
from urllib.request import Request, urlopen


BASE = "http://127.0.0.1:3030"
PUBLIC_ORIGIN = "https://api.lightwavetech.cn"
ROOT = Path(__file__).resolve().parent


def call(path, *, method="GET", data=None, headers=None):
    request = Request(
        BASE + path,
        data=None if data is None else json.dumps(data).encode(),
        headers={"Content-Type": "application/json", **(headers or {})},
        method=method,
    )
    with urlopen(request, timeout=10) as response:
        payload = json.load(response)
    if payload.get("success") is not True:
        raise RuntimeError(f"New API request failed: {method} {path}")
    return payload.get("data")


def main():
    username = (ROOT / "private" / "admin-username").read_text().strip()
    password = (ROOT / "private" / "admin-password").read_text().strip()
    state = call("/api/setup")
    if not state["status"]:
        if state["root_init"] or state["database_type"] != "postgres":
            raise RuntimeError("Unexpected root or database state for a fresh deployment")
        call(
            "/api/setup",
            method="POST",
            data={
                "username": username,
                "password": password,
                "confirmPassword": password,
                "SelfUseModeEnabled": False,
                "DemoSiteEnabled": False,
            },
        )

    auth = call("/api/user/login", method="POST", data={"username": username, "password": password})
    bearer = {"Authorization": f"Bearer {auth['access_token']}"}
    try:
        call("/api/option/", method="PUT", data={"key": "ServerAddress", "value": PUBLIC_ORIGIN}, headers=bearer)
    finally:
        call(
            "/api/user/auth/logout",
            method="POST",
            headers={**bearer, "Origin": PUBLIC_ORIGIN, "X-Auth-Session": auth["session"]["sid"]},
        )

    status = call("/api/status")
    if status["server_address"] != PUBLIC_ORIGIN or not status["register_enabled"] or not status["password_register_enabled"]:
        raise RuntimeError("Unexpected public address or registration settings")
    if not call("/api/setup")["status"]:
        raise RuntimeError("New API setup is incomplete")
    print("Setup complete. Public address and password registration verified.")


if __name__ == "__main__":
    main()
