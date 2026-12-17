import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

Gio._promisify(Gio.AppInfo, 'launch_default_for_uri_async');
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

export function spotifyItem(value = '') {
    const text = value.trim();
    const match = /^spotify:(track|episode):([a-zA-Z0-9]{22})$/.exec(text) ??
        /^https:\/\/open\.spotify\.com\/(?:intl-[\w-]+\/)?(track|episode)\/([a-zA-Z0-9]{22})\/?(?:[?#].*)?$/.exec(text) ??
        /^\/com\/spotify\/(track|episode)\/([a-zA-Z0-9]{22})$/.exec(text);
    if (!match) return null;
    return {uri: 'spotify:' + match[1] + ':' + match[2], url: 'https://open.spotify.com/' + match[1] + '/' + match[2]};
}

export function jamLink(text) {
    const input = text.trim();
    if (/^https:\/\/(?:spotify\.link|spotify\.app\.link)\/[\w-]+\/?(?:\?[^\s]*)?$/.test(input) ||
        /^https:\/\/open\.spotify\.com\/(?:socialsession|jam)\/[\w-]+\/?(?:\?[^\s]*)?$/.test(input)) return input;
    return null;
}

function note(text) {
    const a = new St.Label({text, style_class: 'ml-hint'});
    a.clutter_text.line_wrap = true;
    a.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return a;
}

export class Features {
    constructor(panel) {
        this.host = panel;
        this.jobs = new Set();
        this.serial = 0;
        this.box = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'ml-drawer'});
    }

    reset() {
        this.serial++;
        this.box.destroy_all_children();
        this.box.hide();
        this.shuffle = this.repeat = null;
        this.shareTrack = null;
    }

    async helper(action, arg = '') {
        const proc = Gio.Subprocess.new(['/usr/bin/python3', this.host.dir.get_child('spotify-helper.py').get_path(),
            action, arg], Gio.SubprocessFlags.STDOUT_PIPE);
        this.jobs.add(proc);
        try {
            const [out] = await proc.communicate_utf8_async(null, null);
            const result = JSON.parse(out);
            if (result.error || !proc.get_successful()) throw Error(result.error || 'Spotify action failed.');
            return result;
        } finally { this.jobs.delete(proc); }
    }

    destroy() {
        this.reset();
        this.keyboard = null;
        for (const proc of this.jobs) proc.force_exit();
    }

    action(parent, title, fn) {
        const generation = this.serial;
        const b = new St.Button({label: title, accessible_name: title, style_class: 'ml-launch',
            can_focus: true, track_hover: true, x_expand: true});
        b.connect('clicked', async () => {
            if (generation !== this.serial || !b.reactive) return;
            b.reactive = false;
            try { await fn(); }
            catch (e) { if (generation === this.serial) this.host._error(e.message); }
            finally { if (generation === this.serial) b.reactive = true; }
        });
        parent.add_child(b);
        return b;
    }

    entry(hint) {
        const field = new St.Entry({hint_text: hint, accessible_name: hint, style_class: 'ml-entry', can_focus: true});
        this.box.add_child(field);
        return field;
    }

    async copy() {
        const p = this.host.player;
        const owner = p.proxy;
        const track = p.metadata;
        let url;
        if (p.app === 'Spotify') {
            url = this.spotifyTrack()?.url;
        } else {
            const direct = track['xesam:url'] ?? '';
            if (/^https:\/\/(?:music\.youtube\.com|www\.youtube\.com)\/watch\?v=[\w-]{11}(?:&.*)?$/.test(direct))
                url = direct;
            else {
                const q = await this.host.queue.read(null);
                const song = q.songs[q.index];
                if (this.host._matches(song) && /^[\w-]{11}$/.test(song.id))
                    url = 'https://music.youtube.com/watch?v=' + song.id;
            }
        }
        if (!this.host.panel || this.host.player.proxy !== owner ||
            this.host.player.metadata['mpris:trackid'] !== track['mpris:trackid']) return;
        if (!url) throw Error('A share link is unavailable for this track.');
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, url);
        this.host._feedback('Track link copied.');
    }

    spotifyTrack() {
        const m = this.host.player.metadata;
        return spotifyItem(m['xesam:url']) ?? spotifyItem(m['mpris:trackid']);
    }

    async open(view) {
        this.reset();
        const serial = this.serial;
        this.box.show();
        if (view === 'spotify-share') {
            const item = this.spotifyTrack();
            if (!item) throw Error('This Spotify item has no shareable link.');
            this.shareTrack = item.uri;
            this.action(this.box, 'Copy link', () => this.copy());
            this.action(this.box, 'Send to a friend on mobile', async () => {
                const result = await this.helper('qr', item.url);
                if (serial !== this.serial) return;
                this.reset();
                this.shareTrack = item.uri;
                this.box.show();
                this.box.add_child(new St.Icon({gicon: Gio.BytesIcon.new(new GLib.Bytes(new TextEncoder().encode(result.svg))),
                    icon_size: 172, x_align: Clutter.ActorAlign.CENTER}));
                this.box.add_child(note('Scan with your phone. In Spotify, tap Share and choose a friend.'));
            });
        } else if (view === 'spotify-jam') {
            this.box.add_child(note('Choose Start a Jam from the Spotify track menu. Hosting requires Premium.'));
            this.action(this.box, 'Open track menu in Spotify', () => this.shortcut(Clutter.KEY_j, false));
            this.action(this.box, 'Manage Jam in Spotify’s queue', () => this.shortcut(Clutter.KEY_q, true));
            const link = this.entry('Paste a Spotify Jam invitation link');
            this.action(this.box, 'Open invitation', async () => {
                const invite = jamLink(link.get_text());
                if (!invite) throw Error('Paste the Spotify invitation URL from your host.');
                await Gio.AppInfo.launch_default_for_uri_async(invite, global.create_app_launch_context(0, -1), null);
                if (serial === this.serial) this.host.panel.menu.close();
            });
        } else {
            await this.queueView(serial);
        }
    }

    async shortcut(key, shift) {
        const p = this.host.player;
        const owner = p.proxy;
        if (!owner || p.app !== 'Spotify') return;
        this.host.panel.menu.close(false);
        try {
            this.keyboard ??= global.stage.get_context().get_backend().get_default_seat()
                .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
            await p.call('org.mpris.MediaPlayer2.Raise');
            await wait(180);
            for (let i = 0; i < 12; i++) {
                await wait(50);
                if (!this.host.panel || this.host.player.proxy !== owner) return;
                const win = global.display.focus_window;
                const names = [win?.get_wm_class(), win?.get_gtk_application_id(), win?.get_sandboxed_app_id?.()];
                if (!names.some(name => /^(com\.spotify\.client|spotify)$/i.test(name ?? ''))) continue;
                const focus = global.stage.get_key_focus();
                if ((focus && focus !== global.stage && focus !== win.get_compositor_private()) || global.get_pointer()[2] &
                    (Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.SHIFT_MASK |
                     Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.SUPER_MASK)) continue;
                const keys = shift ? [Clutter.KEY_Alt_L, Clutter.KEY_Shift_L, key] : [Clutter.KEY_Alt_L, key];
                for (const k of keys) this.keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.PRESSED);
                for (const k of keys.reverse()) this.keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.RELEASED);
                return;
            }
            throw Error('Focus Spotify, then press ' + (shift ? 'Alt+Shift+Q for its queue.' : 'Alt+J for the track menu.'));
        } catch (e) { if (this.host.panel) this.host._feedback(e.message); }
    }

    updateModes() {
        if (!this.shuffle) return;
        const p = this.host.player;
        const shuffle = p.get('Shuffle', null);
        const repeat = p.get('LoopStatus', null);
        this.shuffle.visible = shuffle !== null;
        this.repeat.visible = repeat !== null;
        this.shuffle.label = shuffle ? 'Shuffle on' : 'Shuffle off';
        this.repeat.label = repeat === 'Track' ? 'Repeat track' : repeat === 'Playlist' ? 'Repeat queue' : 'Repeat off';
        this.shuffle.accessible_name = this.shuffle.label;
        this.repeat.accessible_name = this.repeat.label;
    }

    async queueView(serial) {
        const p = this.host.player;
        const modes = new St.BoxLayout({style_class: 'ml-tabs'});
        this.box.add_child(modes);
        this.shuffle = this.action(modes, 'Shuffle', () => p.setProperty('Shuffle', new GLib.Variant('b', !p.get('Shuffle', false))));
        this.repeat = this.action(modes, 'Repeat', () => {
            const next = {None: 'Playlist', Playlist: 'Track', Track: 'None'};
            return p.setProperty('LoopStatus', new GLib.Variant('s', next[p.get('LoopStatus', 'None')] ?? 'None'));
        });
        this.updateModes();
        this.action(this.box, 'Edit queue in Spotify', () => this.shortcut(Clutter.KEY_q, true));
        const loading = note('Reading queue…');
        this.box.add_child(loading);
        let result;
        try { result = await this.helper('queue'); }
        catch (e) {
            if (serial !== this.serial) return;
            loading.text = e.message;
            this.action(this.box, 'Reconnect account', () => this.setup());
            return;
        }
        if (serial !== this.serial) return;
        if (!result.connected) {
            loading.text = this.login ? 'Finish connecting in your browser.' : 'Connect your Spotify account to see upcoming tracks and add songs here.';
            if (!this.login) this.action(this.box, 'Connect queue', () => this.setup());
            else this.action(this.box, 'Refresh', () => this.open('spotify-queue'));
            return;
        }
        loading.text = result.items.length ? 'Up next' : 'Your Spotify queue is empty.';
        for (const title of result.items) this.box.add_child(new St.Label({text: title, style_class: 'ml-row-title'}));
        const link = this.entry('Spotify track or episode link');
        this.action(this.box, 'Add to queue', async () => {
            const item = spotifyItem(link.get_text());
            if (!item) throw Error('Paste a Spotify track or episode link.');
            const added = await this.helper('add', item.uri);
            if (!added.connected) throw Error('Reconnect your Spotify account.');
            if (serial !== this.serial) return;
            this.host._feedback('Added to Spotify’s queue.');
            await this.open('spotify-queue');
        });
        const row = new St.BoxLayout({style_class: 'ml-tabs'});
        this.box.add_child(row);
        this.action(row, 'Refresh', () => this.open('spotify-queue'));
        this.action(row, 'Disconnect', async () => {
            await this.helper('disconnect');
            if (serial === this.serial) await this.open('spotify-queue');
        });
    }

    setup() {
        this.reset();
        this.box.show();
        this.box.add_child(note('Use a Spotify developer app with the redirect URI below.'));
        const redirect = 'http://127.0.0.1:43827/callback';
        this.action(this.box, 'Copy redirect URI', () => {
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, redirect);
            this.host._feedback('Redirect URI copied.');
        });
        this.action(this.box, 'Open Spotify Developer Dashboard', () =>
            Gio.AppInfo.launch_default_for_uri_async('https://developer.spotify.com/dashboard',
                global.create_app_launch_context(0, -1), null));
        const id = this.entry('Spotify application client ID');
        this.action(this.box, 'Continue in browser', async () => {
            if (this.login) return;
            this.login = true;
            try {
                await this.helper('connect', id.get_text().trim());
                if (this.host.panel) this.host._feedback('Spotify queue connected.');
            } catch (e) {
                if (this.host.panel) this.host._feedback(e.message);
            } finally {
                this.login = false;
                if (this.host.panel && this.host.view === 'spotify-queue') await this.open('spotify-queue');
            }
        });
    }
}
