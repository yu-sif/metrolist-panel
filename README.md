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
| Spotify queue | Toggle shuffle, cycle repeat, or choose **Edit queue in Spotify** to open the native queue for selecting, removing or reordering tracks. Connect your account once to preview five upcoming items and add track or episode links directly in the panel. |
| Spotify Jam | Paste a host’s invitation to open it, or choose **Open track menu in Spotify** and select **Start a Jam**. Open the queue to manage an active Jam. Spotify requires Premium to host. |
| Metrolist Share | Click **Share** to copy the current track’s YouTube Music link. Enable Metrolist’s persistent queue if the player omits the link from its metadata. |
| Spotify Share | Choose **Copy link** or **Send to a friend on mobile**. Scan the QR code with your phone, tap **Share** in Spotify and choose the recipient there. |

The desktop queue and Jam shortcuts use Spotify’s own menus. Music playback uses MPRIS. The Metrolist queue preview reads its saved queue and position. [Spotify keyboard shortcuts](https://support.spotify.com/us/article/keyboard-shortcuts/) · [Spotify Jam](https://support.spotify.com/us/article/jam/) · [Spotify Messages](https://support.spotify.com/us/article/messages/)

## Connect the optional Spotify queue

Opening the native Spotify queue works immediately. To preview or add items **inside the panel**, authorize a personal Spotify Web API app for your Spotify account.

1. Create a personal Web API app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard). Spotify requires the app owner to have Premium.
2. Under the app’s redirect URIs, add `http://127.0.0.1:43827/callback` and save it.
3. In the panel, choose **Queue → Connect queue**, enter the app’s **client ID**, then choose **Continue in browser**. Sign in to the same Spotify account as the desktop app.
4. Reopen **Queue**. Use **Refresh** to update the list or paste a track or episode link and choose **Add to queue**. Both actions target that account’s active playback device.

Authorization uses PKCE. Tokens are stored in GNOME Keyring. **Disconnect** removes the locally saved authorization. The Fedora helper uses system Python 3 with PyGObject, libsecret and libqrencode. QR generation runs locally.

## Build from source

From the root of this checkout, run:

```sh
gnome-extensions pack --extra-source=player.js --extra-source=queue.js --extra-source=art.js --extra-source=features.js --extra-source=spotify-helper.py --out-dir=. extension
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
