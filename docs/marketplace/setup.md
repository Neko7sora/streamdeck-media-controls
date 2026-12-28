# Media Controls setup

Media Controls 1.1.2 supports Windows 11 or later (x64) and macOS 13 or later (Apple silicon or Intel). It requires Stream Deck 7.1 or later. Dial actions require Stream Deck +.

1. Install Media Controls from the [Elgato Marketplace](https://marketplace.elgato.com/product/media-controls-c3009ed3-da9b-44ea-8edb-81db01b81ecc).
2. Add a Media Controls action to a key or dial in the Stream Deck app.
3. Start playback in a media app. In the action settings, choose the playback target or use automatic selection. For volume actions, choose the system output or an available app. Play or adjust volume to confirm the action affects the selected target.

Available information and controls depend on the app. If an operation is unavailable, the key or dial shows an alert.

On macOS, start playback in Music or Spotify first. If macOS asks for permission, allow Stream Deck to control the app under System Settings → Privacy & Security → Automation. Volume actions adjust system output. Artwork and app icons for Music and Spotify are unavailable.

| Action | How to use it |
|---|---|
| Play / Pause | Press to play or pause the displayed target. The key can show artwork and track details. |
| Playback Time | See elapsed time, duration and progress for the selected session. |
| Seek Forward / Seek Backward | Move by the configured number of seconds per press when the selected session supports seeking. The default is five seconds. |
| Now Playing + | Rotate to seek (five seconds per tick by default), or select volume mode in settings. Press to play or pause, tap the progress area to seek when supported, or hold the touch strip to cycle through targets. |
| Volume Dial | Rotate to adjust the selected volume. Press or tap to toggle mute. |

Visible fields and text scrolling can be set separately for each key and dial.

## Optional Chrome integration

The companion extension adds browser media information and direct controls for accessible HTML media elements. It requires Chrome 111 or later. On macOS, use extension version 1.1.0 or later.

1. Install the companion extension from the [Chrome Web Store](https://chromewebstore.google.com/detail/stream-deck-media-metadat/iagfcpchjohmpnnlcgppdcadehinhdpa). The store extension ID is `iagfcpchjohmpnnlcgppdcadehinhdpa`.
2. Verify the extension's source. Open **First-time setup** in its popup or options and copy the displayed ID.
3. In a Media Controls action's settings, open **Setup Chrome integration**, paste the ID and click **Register Chrome integration**. This installs a per-user host for the specified ID. The plugin uses Stream Deck's bundled Node.js and registers the host with your normal user permissions.
4. In the extension's options, turn on **Enable sending from the browser** and save. Confirm that the extension shows **Connected to Stream Deck**.
5. Reload any media pages that were already open, start playback and select the browser session in the action settings.

Use the speed keys or turn Now Playing + in playback speed mode to adjust speed in supported Windows apps or with Chrome extension 1.1.2. Press Playback Time to reset to 1×.

Direct Chrome controls support play, pause, stop and seek where available. With Chrome extension 1.1.1 or later, Previous Track and Next Track work on sites that register the corresponding Media Session actions. Web Audio-only players, closed Shadow DOM and inaccessible frames are unsupported. Windows volume actions apply to the system or an app. When a track title is missing, the key or dial shows the page title if available.

If the extension is disconnected, check that Stream Deck is running and sending is enabled, then use **Check again** in the extension. Verify the installed extension ID and register again if it changed. Fully quit and reopen Chrome after changing IDs. If a saved target disappears, reload the media page or restart playback and select the target again.

To test an unpacked extension or register the host manually with Node.js 26 or later, see [manual Chrome registration](../development.md#chrome-拡張の手動登録). For site access, disabling sending and deleting local files, see [data and privacy](privacy.md).

### Updating from an older Chrome bridge

1. Turn off sending in the extension and save.
2. Update and restart the plugin.
3. Register Chrome integration again with the verified extension ID.
4. Fully quit and reopen Chrome so that it starts the updated host.
5. Turn on sending, save and reload your media pages.

The updated host verifies the local TLS 1.3 server with a per-user ML-DSA-65 certificate. Re-registration updates the installed host and its allowed extension ID.
