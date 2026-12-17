import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'query_info_async');
Gio._promisify(Gio.File.prototype, 'load_contents_async');

const priority = GLib.PRIORITY_DEFAULT;
const decoder = new TextDecoder();

export class SavedQueue {
    constructor() {
        this.folders = [
            GLib.build_filenamev([GLib.get_user_config_dir(), 'metrolist', 'settings-blobs']),
            GLib.build_filenamev([GLib.get_home_dir(), '.var/app/com.metrolist.desktop/config/metrolist/settings-blobs']),
        ];
    }

    async read(cancel) {
        for (const folder of this.folders) {
            try {
                return await this._readFolder(folder, cancel);
            } catch (e) {
                if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                    throw e;
            }
        }
        throw new Error('Enable persistent queue in Metrolist to see upcoming tracks.');
    }

    async _readFolder(folder, cancel) {
        const dir = Gio.File.new_for_path(folder);
        const stateFile = dir.get_child('persistentPlaybackState');
        const info = await stateFile.query_info_async('etag::value,standard::size',
            Gio.FileQueryInfoFlags.NONE, priority, cancel);
        if (info.get_size() > 16 * 1024 * 1024)
            throw new Error('Open this large queue in Metrolist.');
        const tag = info.get_attribute_string('etag::value');
        if (!tag || this.tag !== tag || this.folder !== folder) {
            const [bytes, etag] = await stateFile.load_contents_async(cancel);
            const state = JSON.parse(decoder.decode(bytes));
            const q = state.queue;
            const songs = q.songs
                ? q.originalIndices.map(i => q.songs[q.occurrences[i]])
                : q.displayedItems;
            if (!Array.isArray(songs) || songs.some(s => !s?.title))
                throw new Error('Open this queue in Metrolist.');
            this.songs = songs.map(s => ({
                id: s.id,
                title: s.title,
                artist: (s.artists ?? []).map(a => a.name).join(', '),
            }));
            this.tag = etag;
            this.folder = folder;
            this.revision = state.revision;
        }
        const [bytes] = await dir.get_child('persistentPlaybackPosition').load_contents_async(cancel);
        const position = JSON.parse(decoder.decode(bytes));
        if (!this.revision || position.revision !== this.revision ||
            !Number.isInteger(position.currentIndex) || !this.songs[position.currentIndex])
            throw new Error('Waiting for Metrolist to save its current queue…');
        return {songs: this.songs, revision: this.revision, index: position.currentIndex};
    }
}
