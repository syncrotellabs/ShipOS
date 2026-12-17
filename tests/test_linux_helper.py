import importlib.util
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location("linux_helper", Path(__file__).resolve().parents[1] / "runtime/linux_helper.py")
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)


class TrayTests(unittest.TestCase):
    def test_status_distinguishes_configured_ai_from_live_telemetry(self):
        labels = helper.status_labels({"version": "0.2.0-beta.6", "telemetry": {"connected": False}, "ai": {"enabled": True, "model": "qwen3.5:9b"}, "sharing": {"enabled": True, "address": "192.168.42.3"}})
        self.assertEqual(labels["game"], "Game: waiting / stale")
        self.assertEqual(labels["ai"], "AI configured: qwen3.5:9b")
        self.assertEqual(labels["lan"], "LAN: 192.168.42.3:5174")
        self.assertEqual(helper.status_labels({"telemetry": {"connected": True}})["game"], "Game: connected")
        self.assertEqual(helper.status_labels({})["ai"], "AI: disabled")

    def test_service_actions_are_fixed_argument_lists(self):
        for action in ("start", "stop", "restart"):
            self.assertEqual(helper.service_command(action), ["systemctl", "--user", action, "shipos.service"])
        with self.assertRaises(ValueError):
            helper.service_command("stop; echo injected")

    def test_only_loopback_is_allowed(self):
        for url in ("https://example.com/", "http://192.168.42.3/", "http://127.0.0.1@evil.test/", "http://127.0.0.1/?token=x", "http://127.0.0.1/api/"):
            with self.assertRaises(ValueError):
                helper.StatusClient(url)

    def test_sessions_renew_after_server_restart_and_redirects_are_rejected(self):
        state = {"cookie": "first", "sessions": 0, "redirect": False, "target_hits": 0}

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                if state["redirect"]:
                    if self.path == "/target":
                        state["target_hits"] += 1
                    self.send_response(302)
                    self.send_header("Location", "/target")
                    self.end_headers()
                    return
                if self.path == "/api/session":
                    state["sessions"] += 1
                    self.send_response(200)
                    self.send_header("Set-Cookie", "shipos_device=" + state["cookie"] + "; Path=/; HttpOnly")
                elif self.headers.get("Cookie") == "shipos_device=" + state["cookie"]:
                    self.send_response(200)
                else:
                    self.send_response(401)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"version": "test"}).encode())

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            client = helper.StatusClient("http://127.0.0.1:" + str(server.server_port) + "/")
            self.assertEqual(client.status()["version"], "test")
            self.assertEqual(client.status()["version"], "test")
            self.assertEqual(state["sessions"], 1)
            state["cookie"] = "renewed"
            self.assertEqual(client.status()["version"], "test")
            self.assertEqual(state["sessions"], 2)
            state["redirect"] = True
            with self.assertRaises(HTTPError):
                client.status()
            self.assertEqual(state["target_hits"], 0)
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


if __name__ == "__main__":
    unittest.main()
