import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.DBusProxy, 'new', 'new_finish');
Gio._promisify(Gio.DBusProxy.prototype, 'call', 'call_finish');

const path = '/org/mpris/MediaPlayer2';
const root = 'org.mpris.MediaPlayer2';
const player = root + '.Player';
const now = () => GLib.get_monotonic_time();

export class Player {
    constructor(app, changed, report) {
        this.app = app;
        this.lastStarted = 0;
        const name = 'org.mpris.MediaPlayer2.' + app.toLowerCase();
        this.changed = changed;
        this.report = report;
        this.anchor = 0;
        this.at = now();
        this.watch = Gio.bus_watch_name(Gio.BusType.SESSION, name, Gio.BusNameWatcherFlags.NONE,
            (bus, _name, owner) => this._attach(bus, owner),
            () => { this._detach(); this.changed(); });
    }

    _detach() {
        this.cancel?.cancel();
        this.cancel = null;
        if (this.proxy) {
            this.proxy.disconnect(this.propertiesId);
            this.proxy.disconnect(this.signalId);
        }
        this.proxy = null;
        this.wasPlaying = false;
        this.lastStarted = 0;
        this.anchor = 0;
        this.at = now();
    }

    async _attach(bus, owner) {
        this._detach();
        const cancel = this.cancel = new Gio.Cancellable();
        try {
            const proxy = await Gio.DBusProxy.new(bus, Gio.DBusProxyFlags.GET_INVALIDATED_PROPERTIES,
                null, owner, path, player, cancel);
            if (cancel.is_cancelled()) return;
            this.proxy = proxy;
            this.wasPlaying = this.playing;
            if (this.wasPlaying) this.lastStarted = now();
            this.propertiesId = proxy.connect('g-properties-changed', (_p, change) => {
                const playing = this.playing;
                if (playing && !this.wasPlaying) this.lastStarted = now();
                this.wasPlaying = playing;
                const position = change.lookup_value('Position', null);
                if (position)
                    this._anchor(position.get_int64());
                else if (change.lookup_value('Metadata', null) || change.lookup_value('PlaybackStatus', null))
                    this.syncPosition();
                this.changed();
            });
            this.signalId = proxy.connect('g-signal', (_p, _sender, signal, args) => {
                if (signal === 'Seeked') {
                    this._anchor(args.deepUnpack()[0]);
                    this.changed();
                }
            });
            this._anchor(this.get('Position', 0));
            this.changed();
        } catch (e) {
            if (!cancel.is_cancelled()) this.report(e.message);
        }
    }

    get(key, fallback) {
        return this.proxy?.get_cached_property(key)?.recursiveUnpack() ?? fallback;
    }

    get metadata() { return this.get('Metadata', {}); }
    get playing() { return this.get('PlaybackStatus', 'Stopped') === 'Playing'; }
    get position() {
        return this.anchor + (this.playing ? (now() - this.at) * this.get('Rate', 1) : 0);
    }

    _anchor(value) {
        this.anchor = value;
        this.at = now();
        this.sample = (this.sample ?? 0) + 1;
    }

    async syncPosition() {
        const proxy = this.proxy;
        if (!proxy) return;
        const sample = this.sample;
        try {
            const result = await this.call('org.freedesktop.DBus.Properties.Get',
                new GLib.Variant('(ss)', [player, 'Position']));
            if (proxy === this.proxy && this.sample === sample)
                this._anchor(result.recursiveUnpack()[0]);
        } catch (_) { /* The next position signal supplies a fresh anchor. */ }
    }

    async call(method, params = null) {
        if (!this.proxy) throw new Error('Open ' + this.app + ' to control playback.');
        return this.proxy.call(method, params, Gio.DBusCallFlags.NONE, 3500, this.cancel);
    }

    setProperty(key, value) {
        return this.call('org.freedesktop.DBus.Properties.Set', new GLib.Variant('(ssv)',
            [player, key, value]));
    }

    volume(value) {
        return this.setProperty('Volume', new GLib.Variant('d', value));
    }

    seek(track, value) {
        if (!GLib.Variant.is_object_path(track))
            return this.call('Seek', new GLib.Variant('(x)', [Math.round(value - this.position)]));
        return this.call('SetPosition', new GLib.Variant('(ox)', [track, Math.round(value)]));
    }

    destroy() {
        Gio.bus_unwatch_name(this.watch);
        this._detach();
    }
}
