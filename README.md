# Starframe 1.0.0

Starframe is a Windows x64 local clip library and trim editor. It uses Tauri 2, Rust, SQLite, React, TypeScript, plain CSS, WebView2 and the FFmpeg command-line tools. It has no capture or recording service.

## Release information

See the [release notes](CHANGELOG.md), [privacy policy draft](PRIVACY.md), [draft terms](TERMS.md) and [dependency notices](NOTICES.txt). Starframe is a free, non-commercial project. A final license for the original code is pending review.

## Library tools

Open **Filters → Saved filters & smart collections** to save the current search, filter values and sort. Smart collections also appear on the Collections page. Games without custom art use a cached thumbnail from a recent recording as their cover, including games outside Steam.

In **Settings → Library**, open **Storage usage dashboard**. The duplicate check compares content hashes for matching file sizes. It never deletes recordings. Hard links may represent the same underlying disk space. The thumbnail cache target starts at 512 MB. Cleanup runs when work settles and removes stale Starframe preview files from the cache after 24 hours.

Hover over a thumbnail for a muted preview. Low Resource Mode disables previews. The video player can loop and remembers playback positions on this PC. The editor retains its separate trim behavior.

## Removing videos and game categories

Right-click a video and choose **Remove from Starframe**. Confirm to remove its library record even when its drive is offline. Starframe leaves the file on disk and skips that path during folder scans. Use **Import** and pick the file itself to bring it back. Previous tags and draft links are lost. **Delete file from disk** is a separate action for online videos.

Right-click a game in the sidebar or Games view and choose **Remove from Starframe**. The clips move to Uncategorized, including offline clips. Uncategorized is reserved. For missing videos, refresh the library and choose **Remove missing** to clean up the filtered results. Reconnect any drives you want to keep indexed first.

## Editing a sequence

Select a segment and open **Adjust** to change brightness, contrast, saturation, exposure, temperature, playback speed or fades. Reset color leaves timing intact. The controls affect the underlying segment, before overlays. Original recordings stay unchanged.

Right-click a clip and choose **New sequence**, or select several clips and choose **New sequence → Apply**. Open Library on the left to append recordings. Click or drag along the ruler to seek. Use the zoom buttons to expand all tracks together. Drag segments or choose Earlier and Later to rearrange them. Move the playhead and choose Split at playhead. To remove a middle section, split at both ends, click the middle segment and choose Remove segment. Undo restores the last change in this editing session.

The title field renames the draft. Edits are saved in the SQLite library automatically. Wait for Saved before closing. Use Library → Drafts to reopen or delete projects. Reopening the app with an unfinished sequence resumes the last saved version. The project refers to the original files, so keep those files accessible. Drafts are included in library snapshots and excluded from portable settings.

Choose Landscape, Square, Vertical, 4:3 or Custom. Custom uses a width-to-height ratio between 0.25 and 4. Center crop to fill removes the edges instead of adding bars. Render preview builds a temporary video of the current sequence. After changing cuts or layout, render again to review. Render video writes one H.264 video at 30 fps with stereo AAC audio using the draft name. The editor refuses filename collisions.

### Crop, Layers and SFX

- **Crop** edits the selected segment. Move the crop box with the pointer and drag its white corner to resize. Select Free for an unlocked rectangle. The output canvas in Sequence is independent of the crop.
- **Layers** adds text, images, audio and video tracks at the playhead. Select a layer and drag it on the preview to position it. Use the timing fields or drag the layer bar horizontally. Start times are relative to the whole sequence. Later layers appear over earlier ones. Text styling and layout update on a still frame. Render preview plays the composited sequence.
- **Video tracks** accept indexed clips. They start muted. Unmute to mix the first audio stream of an overlay video. Adjust width, opacity, position, trim and timing separately.
- **Audio** references MP3, WAV, OGG, FLAC, AAC and M4A files from disk. Use Trim from to skip the start of a source. Set Start to position it in the sequence. Solo on an audible added layer silences the main sequence and other non-solo layers. Listen auditions up to 30 seconds.
- **SFX** copies imported sounds to an SFX directory inside the configured media folder. Edit the display name, enter a category, favorite or search sounds. Drag the handle to the main timeline or click Add to reuse the sound at the playhead. Sounds and referenced media need separate file backups. The SQLite snapshot stores their metadata.

## Organizing your library

- **Themes** start with Cosmic Midnight. Open Settings → Theme to switch to Starlight Blue & Charcoal, preview eight colors, or save your own palette. Reset colors restores the selected preset. Save updates a custom preset.
- **Sidebar layout** in Settings lets you drag rows by their handles, move them with arrows, name sections, hide entries, and enter symbols or emoji. A heading collapses the entries below it up to the next heading. Settings stays accessible. Use the star next to a game to pin it and the arrow to move it up.
- **Selection** supports Ctrl-click, Shift-click, Ctrl+A and optional checkboxes under Appearance. Escape clears the selection. Changes apply to the visible selection. Delete asks for confirmation before sending the selected files to Windows Trash.
- **Edit together** opens the selected available recordings as a temporary project. Click a thumbnail in the bottom filmstrip or use the project list to switch between clips. Return to the library with the same selection and choose Export to write individual files with their trim ranges. Changing selection clears these trims. To combine those trims, return to the same selection and use New sequence.
- **Related recordings** are linked by library ID for new exports. Right-click a recording for View Associated Edits or an edit for View Original Recording. Older exports do not gain guessed relationships.
- **Drop files or folders** from Explorer. Individual video files are indexed directly. Dropped folders join the watched folders. Recordings stay at their original paths.

## Install and start

Run Starframe_1.0.0_x64-setup.exe from GitHub Releases for a per-user installation. For an upgrade, close Starframe and run the newer installer directly. It reuses the previous per-user installation. The build is unsigned. Use Windows Settings → Apps to uninstall. The portable alternative is Starframe.exe inside the extracted portable package. Keep its adjacent FFmpeg files with it. Windows needs the Microsoft Edge WebView2 Evergreen Runtime.

Choose one or more folders with Ctrl or Shift in the folder picker. Import adds more folders later. Starframe stores references to originals. Removing a watched folder stops scanning it and retains existing entries. The first scan populates cards progressively. The drive check runs every 15 seconds while the window is active. Use Refresh after moving many files or reconnecting a drive. The default media location is Starframe under your Windows Videos folder. If the first folder you import is on another drive, Starframe tries a Starframe folder at that drive’s root, then inside the recording folder. If neither is writable, it tries Videos and then the local app data folder. You can override both paths in Settings.

- **Library** supports grid and list views. Filters classify short clips as up to 60 seconds and full recordings as 10 minutes or longer. Recent is the viewing history.
- **Games** uses the nearest descriptive folder name, skipping common recording directories and numeric dates. This is a heuristic. Double-click the title to edit it. Enter or clicking away saves a nonempty title. Escape cancels. Right-click for game assignment, tags, collections or the separate **Rename File** command. That command preserves the extension, asks for confirmation and refuses collisions. Use Games → … to rename or merge a group. Custom images stay in the local database. Editing a library title or organizing a clip leaves the original on disk unchanged.
- **Playback** uses installed WebView2 codecs. Opening a video creates a temporary HTTP listener bound to 127.0.0.1 for that clip only. It uses a random URL, accepts read requests for that single file, streams bounded buffers and stops when you leave the player. If a container or codec fails, choose the H.264 preview action. This writes a temporary full-length MP4 under the cache folder. It needs space and processing time. Starframe attempts cleanup when leaving the player. A crash can leave preview files or partial exports. Check available disk space before long jobs.
- **Edit** supports dragging the handles, entering seconds or hh:mm:ss.sss, Space to play, arrows to seek five seconds, Shift+arrows to step by nominal frame duration, I/O to mark bounds, Ctrl+Z/Y for undo and redo, Esc to dismiss. Frame stepping and web preview timing are approximate with variable frame rates. The upper seek bar starts at zero for the selected range. The lower strip and the in/out fields use original timestamps. Play stops at the out point and restarts at the in point. Output volume affects both monitoring and the exported audio. Playback volume only affects monitoring. Share in the player targets the source. Export first to share a selection.
- **Export** writes a new file only. Precise is the default. Fast copies video streams and can include extra frames around the start. Container incompatibility can require Precise. Precise encodes the selection using H.264 or VP9, preserving dimensions and frame timing by default. Original in Precise is a high-quality target. Hardware choices require compatible NVIDIA, Intel or AMD hardware and drivers. Choose libx264 for CPU encoding. The exporter does not preserve subtitles or HDR metadata.
- **Deletion** always requires confirmation. Starframe requests Windows trash handling. External media may not support recovery. Keep separate backups.

## Mixer and artwork

- **Audio mixer** reads all audio streams from the source on import or when opening older clips. Each track uses its embedded title, handler or language when available. Rename it in place. Names and fader settings are specific to that library clip. Clear the checkbox to exclude a combined OBS track or any other source from both monitoring and export. M mutes. S isolates one or several tracks. A muted or disabled track stays excluded even when soloed.
- **Stereo mix** sums included tracks with their fader gains and the master output gain. Lower levels if the combined audio clips. **Separate streams** preserves each included track independently. A player may play just the first stream by default. Exporting with no active tracks creates silent video. Precise uses AAC for MP4/MKV and Opus for WebM. Fast can copy eligible audio directly.
- Editor monitoring uses stereo Web Audio at 48 kHz and eight-second FFmpeg blocks. It decodes only during playback. Variable speed changes monitored pitch. Precise cuts are subject to frame and sample boundaries. Use normal speed to compare to the export.
- Automatic Steam artwork matching uses local Steam installation metadata and a built-in alias list. Only public app IDs are looked up online. Turn off automatic retrieval under Settings → Sharing & integrations. Games → … lets you search Steam by title or choose your own image. Manual searches send the typed query to Steam. Cached icons live under %LOCALAPPDATA%/local.starframe.desktop/game-icons and assigned images are saved in SQLite. Unavailable artwork falls back to the gamepad symbol. Steam site changes can affect lookup.

## Integrations

**ShareX** looks in common install locations including Steam's Updates directory. Select ShareX.exe manually in Settings if needed. Test checks the path without uploading. After confirmation Starframe passes the path as a single argument under the [ShareX CLI file workflow](https://getsharex.com/docs/command-line-arguments). The destination, history and final result are controlled by ShareX. Verify the destination in ShareX before sharing. Configure ShareX to copy the YouTube URL after upload. Starframe checks for a new link for up to 30 minutes after handoff, one clip at a time. It asks before replacing a link or using a link from an unrecognized clipboard owner. Use Share to stop checking or copy a saved link. Linked videos appear in Uploaded Clips.

Use **Share** from a clip, the player or the export result. Choose ShareX, YouTube or Ask every time under Settings → Sharing & integrations. Turn off native YouTube to hide the setup and upload options. The encrypted connection stays on this computer until you disconnect it. Offline mode blocks new online commands and ShareX handoffs.

**Upload privately to YouTube** and **Upload unlisted to YouTube** send the selected file immediately with the clip title, tags and automatic description. Anyone with an unlisted link can watch. Use **YouTube upload options** for metadata, visibility or an existing link. To share a trim, export it first and select Share on the completed export. Channel identity and real uploads are still unverified. Avoid sending if you are unsure which channel is connected.

**One-time setup** opens on the first upload attempt or via Settings → Sharing & integrations → Connect YouTube. Each new connection starts at step 1. Follow the seven screens in order using Next and Back. Start by creating your Google Cloud project and keep it selected through the next steps. Starframe guides you through enabling YouTube, registering your account, copying the permission and downloading your desktop client before the sign-in screen. The setup button checks only matching client_secret JSON files in Downloads. Choose JSON works for renamed files or other folders. Signing in alone never uploads a recording. Google may require reauthorization later.

Protect the original JSON. Starframe uses the [desktop OAuth flow](https://developers.google.com/identity/protocols/oauth2/native-app) with PKCE and a loopback callback. It requests youtube.upload and stores credentials using Windows DPAPI. Disconnect removes the encrypted local credentials. To revoke the Google grant, remove access in your Google account too.

In Settings → Sharing & integrations → YouTube, choose the default visibility for the options dialog. It starts as private. Quick buttons always use their labeled visibility. An optional description template can include {title}, {game} and {tags}. Review or edit the generated description in YouTube upload options. Confirm the destination and privacy before sending. Uploads use [resumable upload requests](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol) in 8 MiB chunks. This version does not persist interrupted sessions. Check Studio before retrying. Google can restrict unaudited projects to private uploads. Custom thumbnails require channel eligibility and a JPEG or PNG up to 2 MB.

## Storage and development

- Metadata and settings live under %LOCALAPPDATA%/local.starframe.desktop/library.sqlite. Use Settings → Backup & recovery to save a consistent SQLite snapshot. A backup contains private paths and library metadata, so keep it safe. Save your media and thumbnail files separately. To recover, choose Restore library and select a trusted .sqlite file. Automatic snapshots before migration and restore live in %LOCALAPPDATA%/local.starframe.desktop/backups. An unreadable database can be archived from the opening screen while recovering from a backup. A library from a newer schema requires a compatible build.
- Export settings writes a portable JSON file for appearance, playback, performance, export and integration preferences. Import merges these into existing settings. Paths, accounts, credentials and Windows startup stay on this PC. Launch at Windows startup reads the current user’s Run entry and checks for a disabled startup item. Changing regular settings does not register Starframe.
- Media storage uses .starframe-cache and Exports under the selected Starframe folder. Only UUID-named JPGs in the dedicated cache are cleared by Clear thumbnail cache.
- Use Windows 10/11 x64, Node 22.18+ or 24, npm, current Rust stable MSVC, Visual Studio C++ Build Tools, Windows SDK, WebView2 and PowerShell 7. From this directory run `./scripts/build.ps1`. This downloads the [Gyan essentials build](https://www.gyan.dev/ffmpeg/builds/) if needed and runs npm ci, TypeScript, Vite and Tauri NSIS. To use a pinned FFmpeg build place ffmpeg.exe, ffprobe.exe and LICENSE in tools first.
- For development run `npm run dev` and `npm run tauri -- dev` in separate terminals. For a production CLI build run `npm run build` then `npm run tauri -- build --bundles nsis`. Default MSVC output is under src-tauri/target/release. Use the same toolchain and target for all Rust commands.
- Run `node tests/model.mjs` and `cargo test --release --manifest-path src-tauri/Cargo.toml`. Run `./scripts/build.ps1 -Smoke` for an isolated WebView test with generated media. The smoke feature injects test automation and uses a separate SQLite database in the test working directory. Run python tests/audio.py with the smoke run’s sandbox/Videos/Starframe/Exports directory as its argument to check the output frequencies and gains. For the optional streaming regression set STARFRAME_TEST_CLIP to a long test MP4 and run Rust tests with -- --test-threads=1. **Rebuild without smoke before packaging.**
- src/model.ts handles sorting and filtering. src/store.ts handles IPC, persisted preferences, window events and thumbnail scheduling. src/main.tsx contains the virtualized library, src/player.tsx the editor and transfer dialogs, and src/settings.tsx the preferences. Rust modules handle SQLite and filesystem events (library), FFmpeg (media), Google (youtube), and Tauri commands (main).
- Before redistribution review third-party license requirements, including the bundled FFmpeg GPL build and corresponding source obligations. See FFmpeg-LICENSE.txt, [FFmpeg legal information](https://ffmpeg.org/legal.html) and [Gyan build sources](https://www.gyan.dev/ffmpeg/builds/). This is a local unsigned build.

