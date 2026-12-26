<p align="center">
  <img src="docs/starframe.svg" width="100%" alt="Starframe — OBS gets the clip. Starframe gets it ready to share.">
</p>

<p align="center">
  <strong>A Medal-style clip library and editor for OBS Replay Buffer.</strong><br>
  Keep your recording setup. Find the good bits, cut them down, and send them to your friends.
</p>

<p align="center">
  <a href="https://github.com/ExactlySol/Starframe/releases/latest"><img src="docs/download.svg" width="254" alt="Download Starframe for Windows"></a>
</p>
<p align="center">
  Windows 10 &amp; 11 · 64-bit · Installer or portable ZIP<br>
  <a href="docs/CHANGELOG.md">What’s new</a> · <a href="docs/GUIDE.md">User guide</a> · <a href="docs/YOUTUBE.md">Connect YouTube </a> · <a href="ROADMAP.md">What’s planned</a> · <a href="app/">App source</a> · <a href="docs/">Documentation</a>
</p>

## From replay to highlight

| Find it | Cut it | Keep it |
| --- | --- | --- |
| Group clips by game, tag your best plays, and save searches. | Trim the dead time, join clips, and balance your mic and game audio. | Export a new video. Your original recording stays untouched. |

![Starframe’s editor with a trim timeline and separate audio tracks](docs/editor.png)

<details>
<summary><strong>Take a look at the clip library</strong></summary>

![Starframe’s library with game folders, filters and a sample recording](docs/library.png)

</details>

### Get started

1. **In OBS**, save a replay. If you already have clips, skip this step.
2. **In Starframe**, choose the folder where OBS saves your videos.
3. Open a clip, choose **Edit**, then **Export new file**.

Starframe works with existing recordings. You can edit and export offline without signing in.

## Share it your way

<table>
<tr>
<td width="50%" valign="top">

### YouTube

Connect one or more channels and choose where each clip goes. Set a title, thumbnail, and visibility, then upload right from Starframe. Resume interrupted uploads from the queue.

**[Connect YouTube with screenshots →](docs/YOUTUBE.md)**

</td>
<td width="50%" valign="top">

### ShareX

Already use ShareX? Choose **Share with ShareX** to send the clip through your usual setup. ShareX controls where it goes and who can see it.

When ShareX copies a YouTube link, Starframe can save it with the clip in **Uploaded Clips**.

</td>
</tr>
</table>

> [!TIP]
> Want both options? Open **Settings → Sharing & integrations**, turn on **Enable native YouTube**, and set **Preferred provider** to **Ask every time**.

<details>
<summary><strong>Set up ShareX and automatic YouTube links</strong></summary>

1. Open [ShareX](https://getsharex.com/) and check the file destination and visibility. If you use YouTube, enable **Copy URL to clipboard** after upload.
2. In Starframe, open **Settings → Sharing & integrations → Use running ShareX**. Confirm the path, then choose **Test ShareX path**.
3. Select **Share → Share with ShareX** and confirm the file. Starframe watches for a new YouTube link for up to 30 minutes. Keep it open and finish one upload at a time.
4. If Starframe asks before attaching a link, check that it belongs to the right clip.

</details>

## License and credit

Starframe is open source under the [BSD 2-Clause License](LICENSE.md). You can use it commercially, modify it, and share or sell your own builds.

**Giving credit is simple.** Keep the full license, including the copyright notice for Starframe contributors, both conditions, and the disclaimer. Keep it in source copies and include it with distributed builds, for example in the documentation or a bundled license file. You don't need to credit Starframe in videos you export.

Third-party components such as FFmpeg keep [their own licenses](docs/NOTICE.md).

---

[Code signing policy](docs/SIGNING.md) · [User guide](docs/GUIDE.md) · [Privacy](docs/PRIVACY.md) · [Terms](docs/TERMS.md) · [License](LICENSE.md) · [Third-party notices](docs/NOTICE.md)

**New to uploading? [Follow the illustrated YouTube setup guide →](docs/YOUTUBE.md)**
