"""Run with /usr/bin/python3 -m unittest discover -s tests on Fedora."""
import base64
import hashlib
import importlib.util
import json
import unittest
import urllib.parse
import urllib.request
from pathlib import Path
from threading import Thread
from unittest.mock import patch

import gi
gi.require_version("Secret", "1")
from gi.repository import Gio, Secret

source = Path(__file__).resolve().parents[1] / "extension" / "spotify-helper.py"
spec = importlib.util.spec_from_file_location("spotify_helper", source)
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)


class QueueTests(unittest.TestCase):
    def test_unconnected_account(self):
        with patch.object(Secret, "password_lookup_sync", return_value=None):
            self.assertEqual(helper.queue_action("queue", ""), {"connected": False})

    def test_queue_refresh_and_add(self):
        stored = json.dumps(dict(client="test-client", access="old", refresh="refresh", expires=0))
        tokens = {"access_token": "access", "refresh_token": "rotated", "expires_in": 3600}
        queue = {"queue": [{"name": str(i)} for i in range(7)]}
        with patch.object(Secret, "password_lookup_sync", return_value=stored) as lookup, \
             patch.object(Secret, "password_store_sync", return_value=True) as store, \
             patch.object(helper, "request", side_effect=[tokens, queue, {}]) as request:
            self.assertEqual(helper.queue_action("queue", "")["items"], ["0", "1", "2", "3", "4"])
            lookup.return_value = store.call_args.args[4]
            self.assertEqual(json.loads(lookup.return_value)["refresh"], "rotated")
            uri = "spotify:episode:" + "A" * 22
            helper.queue_action("add", uri)
            request.assert_called_with(helper.QUEUE + "?" + urllib.parse.urlencode({"uri": uri}),
                                       token="access", method="POST")

    def test_pkce_round_trip(self):
        params = {}
        threads = []

        def browser(url, _context):
            params.update(urllib.parse.parse_qs(urllib.parse.urlsplit(url).query))

            def callback():
                for state in ["unrelated", params["state"][0]]:
                    link = helper.CALLBACK + "?" + urllib.parse.urlencode({"code": "test-code", "state": state})
                    try:
                        with urllib.request.urlopen(link, timeout=4):
                            pass
                    except urllib.error.HTTPError as error:
                        error.close()
                        if error.code != 404:
                            raise
            thread = Thread(target=callback)
            thread.start()
            threads.append(thread)

        with patch.object(Gio.AppInfo, "launch_default_for_uri", side_effect=browser), \
             patch.object(helper, "request", return_value={"access_token": "test"}) as exchange:
            self.assertEqual(helper.authorize("a" * 32), {"access_token": "test"})
        for thread in threads:
            thread.join(4)
        form = exchange.call_args.kwargs["form"]
        self.assertEqual(form["code"], "test-code")
        digest = hashlib.sha256(form["code_verifier"].encode()).digest()
        self.assertEqual(params["code_challenge"], [base64.urlsafe_b64encode(digest).rstrip(b"=").decode()])
        self.assertEqual(params["redirect_uri"], [helper.CALLBACK])

    def test_qr_only_accepts_public_media_links(self):
        with self.assertRaises(ValueError):
            helper.qr("https://example.org/track/" + "A" * 22)
        self.assertIn("<svg", helper.qr("https://open.spotify.com/track/" + "A" * 22)["svg"])
