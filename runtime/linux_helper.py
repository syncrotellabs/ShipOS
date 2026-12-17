#!/usr/bin/env python3
"""Linux desktop controls for the existing per-user ShipOS service."""

import http.cookiejar
import json
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

LOCAL_URL = "http://127.0.0.1:5174/"
SERVICE = "shipos.service"


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        raise urllib.error.HTTPError(request.full_url, code, "Redirect refused", headers, fp)


class StatusClient:
    """Keep the local admin cookie in memory; never use proxies or redirects."""

    def __init__(self, base_url=LOCAL_URL):
        parsed = urllib.parse.urlsplit(base_url)
        if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path != "/":
            raise ValueError("The tray can connect only to the loopback ShipOS server.")
        self.base_url = base_url
        self.lock = threading.Lock()
        self.opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), NoRedirects(),
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
        )

    def get(self, route):
        with self.opener.open(self.base_url + route, timeout=3) as response:
            data = response.read(262145)
            if len(data) > 262144:
                raise ValueError("Oversized status response")
            value = json.loads(data)
            if not isinstance(value, dict):
                raise ValueError("Invalid status response")
            return value

    def status(self):
        with self.lock:
            return self.authenticated_status()

    def authenticated_status(self):
        try:
            return self.get("api/status")
        except urllib.error.HTTPError as error:
            if error.code != 401:
                raise
        self.get("api/session")
        return self.get("api/status")


def status_labels(status):
    telemetry = status.get("telemetry") or {}
    ai = status.get("ai") or {}
    sharing = status.get("sharing") or {}
    return {
        "server": "ShipOS " + str(status.get("version", "local beta"))[:50] + " — running",
        "game": "Game: connected" if telemetry.get("connected") else "Game: waiting / stale",
        "ai": "AI configured: " + str(ai.get("model", ""))[:80] if ai.get("enabled") else "AI: disabled",
        "lan": "LAN: " + str(sharing.get("address", ""))[:45] + ":5174" if sharing.get("enabled") else "LAN sharing: off",
    }


def service_command(action):
    if action not in ("start", "stop", "restart"):
        raise ValueError("Unsupported service action")
    return ["systemctl", "--user", action, SERVICE]


def main():
    import gi
    gi.require_version("Gtk", "3.0")
    gi.require_version("AyatanaAppIndicator3", "0.1")
    from gi.repository import Gtk, Gio, GLib, GLibUnix, AyatanaAppIndicator3

    class ShipOS(Gtk.Application):
        def __init__(self):
            super().__init__(application_id="com.echoboard.ShipOS", flags=Gio.ApplicationFlags.HANDLES_COMMAND_LINE)
            self.client = StatusClient()
            self.polling = False
            self.changing_service = False
            self.last_status = None
            self.timer = None

        def do_startup(self):
            Gtk.Application.do_startup(self)
            self.hold()
            self.indicator = AyatanaAppIndicator3.Indicator.new(
                "shipos", "shipos", AyatanaAppIndicator3.IndicatorCategory.APPLICATION_STATUS,
            )
            self.indicator.set_title("ShipOS")
            self.menu = Gtk.Menu()
            self.status_items = {key: self.item(label, enabled=False) for key, label in (
                ("server", "ShipOS — checking local service…"), ("game", "Game: checking…"),
                ("ai", "AI: checking…"), ("lan", "LAN: checking…"),
            )}
            self.separator()
            telemetry = self.item("Open Telemetry", lambda *_: self.open_page(""))
            self.item("Open Mission Control", lambda *_: self.open_page("?page=story"))
            self.item("Open data and backups", self.open_data)
            self.item("View service logs", self.show_logs)
            self.separator()
            self.controls = [self.item(label, lambda _, action=action: self.control(action)) for label, action in (
                ("Start ShipOS service", "start"), ("Restart ShipOS service", "restart"),
                ("Stop ShipOS service (disconnects game)", "stop"),
            )]
            self.separator()
            self.item("Quit tray helper (keep ShipOS running)", lambda *_: self.quit())
            self.menu.show_all()
            self.indicator.set_menu(self.menu)
            self.indicator.set_secondary_activate_target(telemetry)
            self.indicator.set_status(AyatanaAppIndicator3.IndicatorStatus.ACTIVE)
            self.timer = GLib.timeout_add_seconds(5, self.poll)
            self.poll()

        def item(self, label, callback=None, enabled=True):
            item = Gtk.MenuItem.new_with_label(label)
            item.set_sensitive(enabled)
            if callback:
                item.connect("activate", callback)
            self.menu.append(item)
            return item

        def separator(self):
            self.menu.append(Gtk.SeparatorMenuItem())

        def do_command_line(self, command_line):
            arguments = command_line.get_arguments()[1:]
            if arguments not in ([], ["--open"], ["--missions"], ["--tray"]):
                return 2
            if arguments != ["--tray"]:
                query = "?page=story" if arguments == ["--missions"] else ""
                self.open_page(query)
            return 0

        def run_worker(self, work, done):
            def worker():
                try:
                    result, error = work(), None
                except Exception as caught:
                    result, error = None, caught
                GLib.idle_add(done, result, error)
            threading.Thread(target=worker, daemon=True).start()

        def poll(self):
            if self.polling:
                return True
            self.polling = True
            self.run_worker(self.client.status, self.polled)
            return True

        def polled(self, result, error):
            self.polling = False
            self.last_status = result if error is None else None
            labels = status_labels(result) if error is None else {
                "server": "ShipOS — offline / starting", "game": "Game: unavailable",
                "ai": "AI configuration: unavailable", "lan": "LAN status: unavailable",
            }
            for key, label in labels.items():
                self.status_items[key].set_label(label)
            self.indicator.set_icon_full("shipos", labels["server"] + "; " + labels["game"])
            return False

        def control(self, action, after=None):
            if self.changing_service:
                return
            self.changing_service = True
            for item in self.controls:
                item.set_sensitive(False)
            def work():
                subprocess.run(service_command(action), check=True, capture_output=True, text=True, timeout=45)
                if after:
                    deadline = time.monotonic() + 10
                    probe = StatusClient()
                    while True:
                        try:
                            probe.status()
                            break
                        except Exception:
                            if time.monotonic() >= deadline:
                                raise
                            time.sleep(0.25)
            def done(_, error):
                self.changing_service = False
                for item in self.controls:
                    item.set_sensitive(True)
                if error:
                    self.notice("ShipOS service needs attention", "Could not " + action + " the service. Open View service logs for details.")
                elif after:
                    after()
                self.poll()
                return False
            self.run_worker(work, done)

        def open_page(self, query):
            # This only starts the already-configured service; it never creates a second server.
            self.control("start", lambda: self.launch_uri(LOCAL_URL + query))

        def launch_uri(self, uri):
            try:
                Gio.AppInfo.launch_default_for_uri(uri, None)
            except GLib.Error:
                self.notice("Unable to open the application", "Open " + uri + " in your browser or file manager.")

        def open_data(self, *_):
            directory = (self.last_status or {}).get("dataDir")
            if not directory or not Path(directory).is_absolute():
                self.notice("Data folder unavailable", "Start ShipOS and wait for its status to refresh.")
                return
            self.launch_uri(Path(directory).as_uri())

        def notice(self, title, message):
            dialog = Gtk.MessageDialog(message_type=Gtk.MessageType.INFO, buttons=Gtk.ButtonsType.CLOSE, text=title)
            dialog.set_application(self)
            dialog.format_secondary_text(message)
            dialog.connect("response", lambda window, _: window.destroy())
            dialog.show_all()

        def show_logs(self, *_):
            window = Gtk.ApplicationWindow(application=self, title="ShipOS service logs")
            window.set_default_size(900, 500)
            scroll = Gtk.ScrolledWindow()
            text = Gtk.TextView(editable=False, monospace=True, wrap_mode=Gtk.WrapMode.WORD_CHAR)
            text.get_buffer().set_text("Reading the latest 150 service log entries…")
            scroll.add(text)
            window.add(scroll)
            window.show_all()
            def work():
                return subprocess.run(["journalctl", "--user", "-u", SERVICE, "-n", "150", "--no-pager"], check=True, capture_output=True, text=True, timeout=10).stdout
            def done(result, error):
                text.get_buffer().set_text("Could not read the service journal." if error else result)
                return False
            self.run_worker(work, done)

        def do_shutdown(self):
            if self.timer:
                GLib.source_remove(self.timer)
            self.indicator.set_status(AyatanaAppIndicator3.IndicatorStatus.PASSIVE)
            Gtk.Application.do_shutdown(self)

    app = ShipOS()
    for signum in (signal.SIGINT, signal.SIGTERM):
        GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, signum, lambda: (app.quit(), False)[1])
    return app.run(sys.argv)


if __name__ == "__main__":
    sys.exit(main())
