import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import GdkPixbuf from 'gi://GdkPixbuf';

Gio._promisify(Soup.Session.prototype, 'send_async');
Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_at_scale_async', 'new_from_stream_finish');

// Match the 12 px control radius on the 76 px artwork tile, at any icon scale.
function coverTile(pix) {
    const cropSize = Math.min(pix.width, pix.height);
    const crop = pix.new_subpixbuf(Math.floor((pix.width - cropSize) / 2),
        Math.floor((pix.height - cropSize) / 2), cropSize, cropSize);
    const side = 152;
    const square = crop.scale_simple(side, side, GdkPixbuf.InterpType.BILINEAR).add_alpha(false, 0, 0, 0);
    const rgba = square.get_pixels();
    const radius = side * 12 / 76;
    // Only the corner pixels need masking. Mirror coverage into the other corners.
    for (let y = 0; y < Math.ceil(radius); y++) {
        for (let x = 0; x < Math.ceil(radius); x++) {
            const distance = Math.hypot(radius - x - 0.5, radius - y - 0.5);
            const coverage = Math.min(1, Math.max(0, radius + 0.5 - distance));
            for (const row of [y, side - y - 1]) {
                for (const col of [x, side - x - 1]) {
                    const alpha = row * square.rowstride + col * 4 + 3;
                    rgba[alpha] = Math.round(rgba[alpha] * coverage);
                }
            }
        }
    }
    return GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(rgba), square.colorspace,
        true, 8, side, side, square.rowstride);
}

export class Cover {
    constructor(apply) {
        this.apply = apply;
        this.session = new Soup.Session({timeout: 8});
    }

    async set(uri) {
        if (this.uri === uri) return;
        this.uri = uri;
        this.cancel?.cancel();
        const cancel = this.cancel = new Gio.Cancellable();
        this.apply(null, '#d1bcff');
        if (!uri) return;
        let stream;
        try {
            if (uri.startsWith('https://')) {
                const msg = Soup.Message.new('GET', uri);
                stream = await this.session.send_async(msg, GLib.PRIORITY_DEFAULT, cancel);
                if (msg.status_code !== 200) return;
            } else if (uri.startsWith('file:///')) {
                stream = await new Promise((resolve, reject) => {
                    Gio.File.new_for_uri(uri).read_async(GLib.PRIORITY_DEFAULT, cancel, (file, res) => {
                        try { resolve(file.read_finish(res)); } catch (e) { reject(e); }
                    });
                });
            } else return;
            const pix = await GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, 176, 176, true, cancel);
            if (cancel.is_cancelled()) return;
            const tile = coverTile(pix);
            const bytes = tile.get_pixels();
            let weight = 0;
            const sums = [0, 0, 0];
            for (let y = 0; y < tile.height; y += 8) {
                for (let x = 0; x < tile.width; x += 8) {
                    const i = y * tile.rowstride + x * tile.n_channels;
                    if (!bytes[i + 3]) continue;
                    const rgb = bytes.subarray(i, i + 3);
                    const w = Math.max(...rgb) - Math.min(...rgb);
                    weight += w;
                    sums.forEach((_, c) => { sums[c] += rgb[c] * w; });
                }
            }
            const accent = weight ? 'rgb(' + sums.map(v => Math.round(157 + 98 * v / (255 * weight))).join(',') + ')' : '#d1bcff';
            this.apply(tile, accent);
        } catch (_) { /* Keep the music icon if artwork is unavailable. */ }
        finally { if (stream) stream.close_async(GLib.PRIORITY_DEFAULT, null, null); }
    }

    destroy() { this.cancel?.cancel(); this.session.abort(); }
}
