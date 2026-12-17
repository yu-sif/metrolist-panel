"""On-demand Spotify Web API requests and offline QR generation for the panel."""
import base64
import ctypes
import hashlib
import json
import re
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer


CALLBACK = "http://127.0.0.1:43827/callback"
QUEUE = "https://api.spotify.com/v1/me/player/queue"
TOKEN = "https://accounts.spotify.com/api/token"
ITEM = re.compile(r"spotify:(track|episode):[0-9A-Za-z]{22}")


def request(url, *, form=None, token=None, method=None):
    data = urllib.parse.urlencode(form).encode() if form is not None else None
    headers = {"Authorization": "Bearer " + token} if token else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            body = response.read(2_000_000)
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as error:
        if error.code == 400 and url == TOKEN:
            raise ValueError("Spotify rejected the authorization. Reconnect your account.") from None
        messages = {401: "Spotify authorization expired. Reconnect your account.",
                    403: "Check Spotify Premium, the app’s allowed users, and playback permissions.",
                    404: "Start playback on the Spotify device you want to control.",
                    429: "Spotify is limiting requests. Try again in " + error.headers.get("Retry-After", "a few") + " seconds."}
        raise ValueError(messages.get(error.code, f"Spotify returned HTTP {error.code}.")) from None


def authorize(client):
    from gi.repository import Gio
    if not re.fullmatch(r"[a-fA-F0-9]{32}", client):
        raise ValueError("Enter your 32-character Spotify application client ID.")
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    result = {}

    class Callback(BaseHTTPRequestHandler):
        timeout = 4

        def log_message(self, *args):
            pass

        def do_GET(self):
            uri = urllib.parse.urlsplit(self.path)
            args = urllib.parse.parse_qs(uri.query)
            if uri.path != "/callback" or args.get("state") != [state]:
                self.send_error(404)
                return
            result["code"] = args.get("code", [None])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(b"Return to the GNOME panel. You can close this tab.")

    with HTTPServer(("127.0.0.1", 43827), Callback) as server:
        server.timeout = 1
        args = dict(client_id=client, response_type="code", redirect_uri=CALLBACK, state=state,
                    scope="user-read-playback-state user-modify-playback-state",
                    code_challenge=challenge, code_challenge_method="S256")
        Gio.AppInfo.launch_default_for_uri("https://accounts.spotify.com/authorize?" +
                                           urllib.parse.urlencode(args), None)
        deadline = time.monotonic() + 150
        while not result and time.monotonic() < deadline:
            server.handle_request()
    if not result.get("code"):
        raise ValueError("Spotify sign-in was cancelled or timed out.")
    return request(TOKEN, form=dict(grant_type="authorization_code", client_id=client,
                                    redirect_uri=CALLBACK, code=result["code"], code_verifier=verifier))


def queue_action(action, arg):
    import gi
    gi.require_version("Secret", "1")
    from gi.repository import Secret
    schema = Secret.Schema.new("io.github.yu_sif.MetrolistPanel.Spotify", Secret.SchemaFlags.NONE,
                               {"purpose": Secret.SchemaAttributeType.STRING})
    attrs = {"purpose": "queue"}

    def store(data):
        if not Secret.password_store_sync(schema, attrs, Secret.COLLECTION_DEFAULT,
                                          "Metrolist Panel • Spotify queue", json.dumps(data), None):
            raise ValueError("GNOME Keyring could not save the Spotify authorization.")

    if action == "disconnect":
        Secret.password_clear_sync(schema, attrs, None)
        return {"connected": False}
    if action == "connect":
        token = authorize(arg)
        store(dict(client=arg, refresh=token["refresh_token"], access=token["access_token"],
                   expires=time.time() + token["expires_in"]))
        return {"connected": True}
    saved = Secret.password_lookup_sync(schema, attrs, None)
    if not saved:
        return {"connected": False}
    auth = json.loads(saved)
    if time.time() + 60 >= auth["expires"]:
        token = request(TOKEN, form=dict(grant_type="refresh_token", client_id=auth["client"],
                                         refresh_token=auth["refresh"]))
        auth.update(access=token["access_token"], refresh=token.get("refresh_token", auth["refresh"]),
                    expires=time.time() + token["expires_in"])
        store(auth)
    if action == "add":
        if not ITEM.fullmatch(arg):
            raise ValueError("Enter a Spotify track or episode link.")
        request(QUEUE + "?" + urllib.parse.urlencode({"uri": arg}), token=auth["access"], method="POST")
        return {"connected": True}
    data = request(QUEUE, token=auth["access"])
    return {"connected": True, "items": [item["name"] for item in data.get("queue", [])[:5]
                                         if item and item.get("name")]}


def qr(url):
    if not re.fullmatch(r"https://open\.spotify\.com/(track|episode)/[A-Za-z0-9]{22}", url):
        raise ValueError("This item has no shareable Spotify link.")

    class Code(ctypes.Structure):
        _fields_ = [("version", ctypes.c_int), ("width", ctypes.c_int),
                    ("data", ctypes.POINTER(ctypes.c_ubyte))]

    lib = ctypes.CDLL("libqrencode.so.4")
    lib.QRcode_encodeString8bit.argtypes = [ctypes.c_char_p, ctypes.c_int, ctypes.c_int]
    lib.QRcode_encodeString8bit.restype = ctypes.POINTER(Code)
    lib.QRcode_free.argtypes = [ctypes.POINTER(Code)]
    lib.QRcode_free.restype = None
    ptr = lib.QRcode_encodeString8bit(url.encode(), 0, 1)
    if not ptr:
        raise ValueError("Could not generate the QR code.")
    try:
        grid = ptr.contents
        w = grid.width
        dots = "".join(f"M{x+4} {y+4}h1v1h-1z" for y in range(w) for x in range(w)
                       if grid.data[y*w+x] & 1)
        return {"svg": f'<svg xmlns="http://www.w3.org/2000/svg" width="246" height="246" viewBox="0 0 {w+8} {w+8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="{dots}"/></svg>'}
    finally:
        lib.QRcode_free(ptr)


if __name__ == "__main__":
    try:
        action = sys.argv[1]
        arg = sys.argv[2] if len(sys.argv) > 2 else ""
        if action not in {"qr", "queue", "add", "connect", "disconnect"}:
            raise ValueError("Unknown panel action.")
        print(json.dumps(qr(arg) if action == "qr" else queue_action(action, arg)))
    except Exception as error:
        print(json.dumps({"error": str(error)}))
        sys.exit(1)
