# Metrolist Panel

A vibe-coded GNOME Shell extension for Spotify and [Metrolist](https://github.com/MetrolistGroup/Metrolist). Keep the song title and artist in your top bar. Click them to open a compact player with album art and controls that pick up the cover’s colors.

![Metrolist Panel showing the song and artist in the top bar, with the player open below](docs/panel.png)

## Install

You’ll need **GNOME Shell 49** and **Metrolist or Spotify for Linux**. Tested on Fedora Workstation 43 with GNOME Shell 49.9 and Metrolist 14.1.0. You can check your shell version with `gnome-shell --version`. [Get Metrolist for Linux](https://github.com/MetrolistGroup/Metrolist#linux).

1. Download the extension ZIP from the [latest release](https://github.com/yu-sif/metrolist-panel/releases/latest). Leave it zipped.
2. From the folder containing the download, run:

   ```sh
   gnome-extensions install metrolist-panel.shell-extension.zip
   ```

3. Sign out of GNOME and sign back in so the shell discovers the new extension. Then enable it:

   ```sh
   gnome-extensions enable metrolist-panel@local
   ```

4. Play a song in either desktop app. Its title and artist should appear beside the headphones icon in the top bar.

To update an existing installation, run `gnome-extensions install --force metrolist-panel.shell-extension.zip` with the new release, then sign out and back in.

## Automatic player selection

Open either desktop app and the panel connects automatically. When both are open, starting playback in one switches the panel to that app. If the selected player pauses while the other is playing, controls follow the playing app. When both are paused, the panel stays with the current one. Closing it switches to the remaining app. The popup shows which player you are controlling.

## Controls

| In the panel | What you can do |
| --- | --- |
| Playback | Pause or resume, skip to the previous or next track, drag the timeline to seek, and adjust the volume. |
| Metrolist queue | See the next five tracks. Select one to advance through the queue, one confirmed skip at a time. For reordering or removal, choose **Edit in Metrolist** and press **Q** in the app. |
| Metrolist Listen Together | Enable Listen Together in Metrolist, then enter an eight-character room code in the panel and choose **Join**. Create rooms in the desktop app. |

For Spotify, use **Open Spotify** to bring the desktop app forward and manage its queue there. Both players expose playback controls through MPRIS. The Metrolist queue preview reads its saved queue and position, so **persistent queue** must be enabled in Metrolist for the preview to work.

## Build from source

From the root of this checkout, run:

```sh
gnome-extensions pack --extra-source=player.js --extra-source=queue.js --extra-source=art.js --out-dir=. extension
gnome-extensions install ./metrolist-panel@local.shell-extension.zip
```

Then follow the sign-out and enable steps above.

## Troubleshooting

- **The extension doesn’t appear.** After signing back in, run `gnome-extensions info metrolist-panel@local` and check that it’s enabled. Confirm that your shell version is 49.
- **The panel says “Open a music player.”** Open Spotify or Metrolist in the same GNOME session and start a track.
- **The queue is empty.** Check that there are upcoming tracks in Metrolist, enable persistent queue, then reopen **Queue** in the panel.

To uninstall, run `gnome-extensions uninstall metrolist-panel@local`.

## Upstream

This is an independent community extension. For the music player, desktop downloads, and Listen Together itself, visit [MetrolistGroup/Metrolist](https://github.com/MetrolistGroup/Metrolist).
