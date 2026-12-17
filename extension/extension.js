import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {Cover} from './art.js';
import {Player} from './player.js';
import {Features} from './features.js';
import {SavedQueue} from './queue.js';

const middle = Clutter.ActorAlign.CENTER;
const box = (style, vertical = false) => new St.BoxLayout({
    style_class: style, orientation: vertical ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL,
});
function label(style, text = '') {
    const actor = new St.Label({style_class: style, text, y_align: middle});
    actor.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return actor;
}
function icon(name, size) { return new St.Icon({icon_name: name + '-symbolic', icon_size: size}); }
function button(style, name, child, click) {
    const btn = new St.Button({style_class: style, accessible_name: name, child,
        can_focus: true, reactive: true, track_hover: true});
    btn.connect('clicked', click);
    return btn;
}
function enabled(actor, on) {
    actor.reactive = actor.can_focus = !!on;
    actor.opacity = on ? 255 : 88;
}
function clock(us) {
    const s = Math.max(0, Math.floor(us / 1e6));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

export default class MetrolistPanel extends Extension {
    enable() {
        this.panel = new PanelMenu.Button(0.5, 'Metrolist');
        this.panel.menu.box.add_style_class_name('ml-popup-surface');
        const strip = box('ml-strip');
        strip.add_child(icon('audio-headphones', 15));
        this.panelTitle = label('ml-panel-title', 'Metrolist');
        this.panelArtist = label('ml-panel-artist');
        strip.add_child(this.panelTitle);
        strip.add_child(this.panelArtist);
        this.panel.add_child(strip);

        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false, style_class: 'ml-item'});
        this.panel.menu.addMenuItem(item);
        this.card = box('ml-card', true);
        item.add_child(this.card);

        const header = box('ml-header');
        this.art = new St.Icon({icon_name: 'audio-headphones-symbolic', style_class: 'ml-art ml-art-empty', icon_size: 28, y_align: middle});
        header.add_child(this.art);
        const titles = box('ml-titles', true);
        titles.y_align = middle;
        titles.x_expand = true;
        this.source = label('ml-album');
        this.title = label('ml-title');
        this.artist = label('ml-artist');
        this.album = label('ml-album');
        for (const a of [this.source, this.title, this.artist, this.album]) titles.add_child(a);
        header.add_child(titles);
        this.card.add_child(header);

        this.controls = box('ml-controls', true);
        this.card.add_child(this.controls);
        this.seek = this._slider('Playback position', () => {
            if (this.seekTrack && this.seekTrack === this.track && this.length)
                this._action(this.player.seek(this.track, this.seek.value * this.length));
        }, () => { this.seekTrack = this.track; });
        this.controls.add_child(this.seek);
        const times = box('ml-times');
        this.elapsed = label('ml-clock');
        this.total = label('ml-clock');
        times.add_child(this.elapsed);
        times.add_child(new St.Widget({x_expand: true}));
        times.add_child(this.total);
        this.controls.add_child(times);

        const transport = box('ml-transport');
        const move = (name, symbol, method) => button('ml-skip', name, icon(symbol, 21), () => {
            this.jump = null;
            this._action(this.player.call(method));
        });
        this.prev = move('Previous track', 'media-skip-backward', 'Previous');
        this.next = move('Next track', 'media-skip-forward', 'Next');
        this.playIcon = icon('media-playback-start', 25);
        this.play = button('ml-play', 'Play', this.playIcon, () => this._action(this.player.call('PlayPause')));
        this.play.x_expand = true;
        for (const a of [this.prev, this.play, this.next]) transport.add_child(a);
        this.controls.add_child(transport);
        const volumeRow = box('ml-volume');
        volumeRow.add_child(icon('audio-volume-medium', 15));
        this.volume = this._slider('Volume', () => this._action(this.player.volume(this.volume.value)));
        volumeRow.add_child(this.volume);
        this.percent = label('ml-clock');
        volumeRow.add_child(this.percent);
        this.controls.add_child(volumeRow);

        const tabs = box('ml-tabs');
        const tab = (name, symbol, view) => {
            const content = box('ml-tab-label');
            content.add_child(icon(symbol, 16));
            content.add_child(label('', name));
            const b = button('ml-tab', name, content, () => this._toggle(view));
            b.x_expand = true;
            tabs.add_child(b);
            return b;
        };
        this.queueTab = tab('Queue', 'view-list-bullet', 'queue');
        this.roomTab = tab('Listen Together', 'system-users', 'room');
        this.card.add_child(tabs);
        this.spotifyQueue = tab('Queue', 'view-list-bullet', 'spotify-queue');
        this.jamTab = tab('Jam', 'system-users', 'spotify-jam');
        this.shareTab = tab('Share', 'send-to', 'share');
        this.features = new Features(this);
        this.card.add_child(this.features.box);
        this.queueBox = box('ml-drawer', true);
        this.roomBox = box('ml-drawer', true);
        this.card.add_child(this.queueBox);
        this.card.add_child(this.roomBox);
        this.queueStatus = label('ml-hint');
        this.rows = box('ml-rows', true);
        this.queueBox.add_child(this.queueStatus);
        this.queueBox.add_child(this.rows);
        const edit = button('ml-launch', 'Open Metrolist to edit the queue',
            label('', 'Edit in Metrolist  ↗'), () => {
                this._action(this.player.call('org.mpris.MediaPlayer2.Raise').then(() => this.panel?.menu.close()));
            });
        this.queueBox.add_child(edit);
        this.queueBox.add_child(label('ml-hint', 'Press Q in Metrolist to reorder or remove tracks.'));
        const roomRow = box('ml-room');
        this.code = new St.Entry({style_class: 'ml-entry', hint_text: '8-character room code',
            accessible_name: 'Listen Together room code', x_expand: true, can_focus: true});
        this.code.clutter_text.set_max_length(8);
        this.join = button('ml-join', 'Join room', label('', 'Join'), () => this._joinRoom());
        this.code.clutter_text.connect('text-changed', () => enabled(this.join, this._validCode()));
        this.code.clutter_text.connect('activate', () => this._joinRoom());
        roomRow.add_child(this.code);
        roomRow.add_child(this.join);
        this.roomBox.add_child(roomRow);
        this.roomBox.add_child(label('ml-hint', 'Enable Listen Together in Metrolist first.'));
        enabled(this.join, false);

        this.launchers = box('ml-tabs');
        for (const [appName, ids] of [
            ['Metrolist', ['Metrolist.desktop', 'com.metrolist.desktop.desktop', 'Metrolist-AppImage.desktop']],
            ['Spotify', ['com.spotify.Client.desktop', 'spotify.desktop', 'spotify_spotify.desktop']],
        ]) {
            const app = ids.map(id => GioUnix.DesktopAppInfo.new(id)).find(Boolean);
            if (!app) continue;
            const title = 'Open ' + appName;
            const launch = button('ml-launch', title, label('', title), () => {
                try { app.launch([], global.create_app_launch_context(0, -1)); this.panel.menu.close(); }
                catch (e) { this._error(e.message); }
            });
            launch.x_expand = true;
            this.launchers.add_child(launch);
        }
        this.card.add_child(this.launchers);
        this.notice = label('ml-error');
        this.notice.clutter_text.line_wrap = true;
        this.notice.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this.card.add_child(this.notice);
        this.notice.hide();
        this.queue = new SavedQueue();
        this.cover = new Cover((pix, color) => {
            if (pix) {
                this.art.remove_style_class_name('ml-art-empty');
                this.art.icon_size = 76;
                this.art.gicon = pix;
            } else {
                this.art.add_style_class_name('ml-art-empty');
                this.art.icon_size = 28;
                this.art.icon_name = 'audio-headphones-symbolic';
            }
            this.play.style = 'background-color: ' + color + ';';
            this.seek.style = this.volume.style = '-barlevel-active-background-color: ' + color + '; color: ' + color + ';';
        });
        this._view(null);
        this.players = ['Metrolist', 'Spotify'].map(app =>
            new Player(app, () => this._selectPlayer(), msg => this._error(msg)));
        this.player = this.players[0];
        this.panel.menu.connect('open-state-changed', (_menu, open) => {
            if (open) {
                this.player.syncPosition();
                this._render();
                this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
                    this._updateTime();
                    this._refreshQueue();
                    return GLib.SOURCE_CONTINUE;
                });
            } else {
                this._stopTimer();
                this._view(null);
                this.notice.hide();
            }
        });
        this._render();
        Main.panel.addToStatusArea(this.uuid, this.panel, 0, 'right');
    }

    _slider(name, commit, start = () => {}) {
        const slider = new Slider(0);
        slider.accessible_name = name;
        slider.add_style_class_name('ml-slider');
        slider.connect('drag-begin', () => { slider.held = true; slider.owner = this.player.proxy; start(); });
        slider.connect('drag-end', () => {
            slider.held = false;
            if (slider.reactive && slider.owner === this.player.proxy) commit();
            slider.owner = null;
            this._render();
        });
        slider.connect('notify::value', () => {
            if (this.updating || !this.player || !slider.reactive) return;
            if (slider === this.seek) this.elapsed.text = clock(slider.value * this.length);
            else this.percent.text = Math.round(slider.value * 100) + '%';
            if (!slider.held) { start(); commit(); }
        });
        return slider;
    }

    _selectPlayer() {
        const connected = this.players.filter(p => p.proxy);
        const playing = connected.filter(p => p.playing);
        let selected;
        if (playing.length) {
            selected = playing.reduce((a, b) => b.lastStarted > a.lastStarted ? b : a);
        } else {
            selected = connected.includes(this.player) ? this.player : connected[0];
        }
        this.player = selected ?? this.players[0];
        if (this.activeProxy !== this.player.proxy) {
            this.activeProxy = this.player.proxy;
            this._view(null);
            this.notice.hide();
            this.code.set_text('');
            this.player.syncPosition();
        }
        this._render();
    }

    _render() {
        const p = this.player;
        const m = p.metadata;
        const title = m['xesam:title'] || '';
        const artist = (m['xesam:artist'] ?? []).join(', ');
        this.track = m['mpris:trackid'];
        this.length = Math.max(0, m['mpris:length'] ?? 0);
        const appName = p.proxy ? p.app : 'Music';
        this.source.text = p.proxy ? p.app : '';
        this.source.visible = !!p.proxy;
        this.panelTitle.text = title || appName;
        this.panelArtist.text = artist ? '·  ' + artist : '';
        this.panelArtist.visible = !!artist;
        this.panel.accessible_name = [appName, title, artist].filter(Boolean).join(' — ');
        this.title.text = title || (p.proxy ? 'Nothing playing' : 'Open a music player');
        this.artist.text = artist || (p.proxy ? '' : 'Metrolist or Spotify');
        this.album.text = m['xesam:album'] || '';
        this.album.visible = !!this.album.text;
        this.launchers.visible = !p.proxy && this.launchers.get_n_children() > 0;
        this.controls.visible = !!p.proxy;
        const spotify = p.app === 'Spotify';
        this.queueTab.get_parent().visible = !!p.proxy;
        this.queueTab.visible = this.roomTab.visible = !spotify;
        this.spotifyQueue.visible = this.jamTab.visible = spotify;
        this.features.updateModes();
        enabled(this.shareTab, !!title);
        if (this.view === 'spotify-share' && this.features.shareTrack !== this.features.spotifyTrack()?.uri)
            this._view(null);
        const control = p.get('CanControl', false);
        enabled(this.play, control && p.get(p.playing ? 'CanPause' : 'CanPlay', false));
        enabled(this.prev, control && p.get('CanGoPrevious', false));
        enabled(this.next, control && p.get('CanGoNext', false));
        enabled(this.seek, control && this.length && this.track && p.get('CanSeek', false));
        enabled(this.volume, control && p.get('Volume', null) !== null);
        this.playIcon.icon_name = p.playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this.play.accessible_name = p.playing ? 'Pause' : 'Play';
        this.updating = true;
        if (!this.volume.held) {
            this.volume.value = Math.max(0, Math.min(1, p.get('Volume', 0)));
            this.percent.text = Math.round(this.volume.value * 100) + '%';
        }
        this.updating = false;
        if (this.panel.menu.isOpen) this.cover.set(m['mpris:artUrl'] || '');
        this._updateTime();
    }

    _updateTime() {
        if (this.seek.held) return;
        const pos = Math.max(0, Math.min(this.player.position, this.length));
        this.updating = true;
        this.seek.value = this.length ? pos / this.length : 0;
        this.updating = false;
        this.elapsed.text = clock(pos);
        this.total.text = this.length ? clock(this.length) : '–:––';
    }

    _toggle(view) {
        if (view === 'share') {
            if (this.player.app === 'Metrolist') {
                this._action(this.features.copy());
                return;
            }
            view = 'spotify-share';
        }
        this._view(this.view === view ? null : view);
    }

    _view(view) {
        this.notice.hide();
        this.view = view;
        this.queueCancel?.cancel();
        this.queueCancel = null;
        this.jump = null;
        this.queueKey = null;
        for (const [id, b, content] of [['queue', this.queueTab, this.queueBox], ['room', this.roomTab, this.roomBox]]) {
            content.visible = view === id;
            if (view === id) b.add_style_pseudo_class('checked');
            else b.remove_style_pseudo_class('checked');
        }
        for (const [id, b] of [['spotify-queue', this.spotifyQueue], ['spotify-jam', this.jamTab], ['spotify-share', this.shareTab]]) {
            if (view === id) b.add_style_pseudo_class('checked');
            else b.remove_style_pseudo_class('checked');
        }
        if (view?.startsWith('spotify-')) this._action(this.features.open(view));
        else this.features.reset();
        if (view === 'room') this.code.grab_key_focus();
        if (view === 'queue') {
            this.rows.destroy_all_children();
            this.queueStatus.text = 'Reading queue…';
            this._refreshQueue();
        }
    }

    _matches(song) {
        const m = this.player.metadata;
        return song?.title === m['xesam:title'] &&
            (!song.artist || song.artist === (m['xesam:artist'] ?? []).join(', '));
    }

    async _refreshQueue() {
        if (this.view !== 'queue' || this.queueCancel) return;
        const cancel = this.queueCancel = new Gio.Cancellable();
        try {
            const q = await this.queue.read(cancel);
            if (cancel.is_cancelled()) return;
            const match = this._matches(q.songs[q.index]);
            if (this.jump) await this._advance(q, match);
            if (cancel.is_cancelled()) return;
            const key = [q.revision, q.index, match, !!this.jump, this.next.reactive].join('/');
            if (this.queueKey === key) return;
            this.queueKey = key;
            this.rows.destroy_all_children();
            const upcoming = q.songs.slice(q.index + 1, q.index + 6);
            this.queueStatus.text = this.jump ? 'Advancing through the queue…' :
                !match ? 'Waiting for the current track to sync…' :
                upcoming.length ? 'Up next' : 'End of queue';
            if (!match) return;
            upcoming.forEach((song, n) => {
                const row = box('ml-row-content');
                const text = box('ml-row-text', true);
                text.x_expand = true;
                text.add_child(label('ml-row-title', song.title));
                if (song.artist) text.add_child(label('ml-row-artist', song.artist));
                row.add_child(text);
                row.add_child(icon('go-next', 13));
                const b = button('ml-row', 'Skip to ' + song.title, row, () => {
                    this.jump = {revision: q.revision, target: q.index + n + 1,
                        from: q.index, deadline: 0, owner: this.player.proxy};
                    this._refreshQueue();
                });
                enabled(b, !this.jump && this.next.reactive);
                this.rows.add_child(b);
            });
        } catch (e) {
            if (!cancel.is_cancelled()) {
                this.jump = null;
                this.queueKey = null;
                this.rows.destroy_all_children();
                this.queueStatus.text = e.message.startsWith('Enable') || e.message.startsWith('Open') ||
                    e.message.startsWith('Waiting') ? e.message : 'Queue unavailable. Open the queue in Metrolist.';
                this.queueStatus.clutter_text.line_wrap = true;
            }
        } finally { if (cancel === this.queueCancel) this.queueCancel = null; }
    }

    async _advance(q, match) {
        const j = this.jump;
        if (j.owner !== this.player.proxy || j.revision !== q.revision || !this.next.reactive ||
            q.index < j.from || q.index > j.from + (j.deadline ? 1 : 0)) {
            this.jump = null;
            this._error('The queue changed. Select the track again.');
            return;
        }
        if (j.deadline && GLib.get_monotonic_time() > j.deadline) {
            this.jump = null;
            this._error('Metrolist did not confirm the skip.');
            return;
        }
        if (!match || (j.deadline && q.index === j.from)) {
            if (!j.deadline) this.jump = null;
            return;
        }
        if (q.index === j.target) { this.jump = null; return; }
        j.from = q.index;
        j.deadline = GLib.get_monotonic_time() + 8e6;
        try { await this.player.call('Next'); }
        catch (e) { if (this.jump === j) { this.jump = null; this._error(e.message); } }
    }

    _validCode() { return /^[a-z0-9]{8}$/i.test(this.code.get_text()); }
    async _joinRoom() {
        if (!this._validCode() || !this.player.proxy || this.player.app !== 'Metrolist') return;
        const owner = this.player.proxy;
        const uri = 'metrolist://listen?code=' + this.code.get_text().toUpperCase();
        try {
            await this.player.call('OpenUri', new GLib.Variant('(s)', [uri]));
            if (this.panel && this.player.proxy === owner) { this.code.set_text(''); this.panel.menu.close(); }
        } catch (e) { this._error(e.message); }
    }

    _action(promise) { promise.catch(e => this._error(e.message)); }
    _feedback(msg) {
        if (!this.panel) return;
        if (!this.panel.menu.isOpen) { Main.notify('Metrolist Panel', msg); return; }
        this.notice.style_class = 'ml-hint';
        this.notice.text = msg;
        this.notice.show();
    }
    _error(msg) {
        if (!this.panel) return;
        this.notice.style_class = 'ml-error';
        this.notice.text = msg;
        this.notice.show();
    }
    _stopTimer() { if (this.timer) GLib.Source.remove(this.timer); this.timer = 0; }
    disable() {
        this._stopTimer();
        this.queueCancel?.cancel();
        this.features.destroy();
        this.cover.destroy();
        for (const player of this.players) player.destroy();
        this.activeProxy = null;
        this.panel.destroy();
        this.panel = null;
    }
}
