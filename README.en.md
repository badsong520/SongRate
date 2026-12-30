# SongRate Minimal Edition

> ⚠️ **Demo 2 测试版 / Demo 2 Pre-release (`v0.2.0-minimal-demo`)**: Early preview build for testing and feedback.

**SongRate Minimal Edition** distills live song rating into **one unified, low-intrusion OBS widget** with zero leaderboard clutter:

- **One Morphing Rail (Playback Progress ↔ Live Rating)**:
  - Quietly tracks live song playback progress (`1.5px` neutral silver rail + muted timestamp).
  - The instant any viewer sends a `1–10` score during a song, the rail smoothly expands to `2.5px` with an ice-mint → pure white luminance glow, fades in the live average & vote count, and glides the **white dot** or **21px horizontal rocket 🚀** smoothly from the current playback position to `score / 10`.
  - After **7 seconds** with no new votes, the score fades out and the indicator glides seamlessly back to live playback progress.
- **All Essential Toggles Kept**: Vote bubbles, album cover, spinning cover, synced lyrics (auto-hides cleanly when unavailable), song title & artist (with clipped long-title marquee), dot vs 21px rocket, and bare vs glass rail.
- **Single-Screen Dashboard + AI Self-Operation**:
  - Single auto-detect live room URL input (Bilibili / Douyin / Twitch / TikTok).
  - Auto-only music detection + one-click web player bridge script + automatic LRCLIB synced lyrics.
  - Built-in 3-second chat self-check and full AI operation docs (`AI_SETUP.md`, `llms.txt`).

## Quick Start

```bash
npm install
npm run build
npm start
```

- Dashboard: `http://127.0.0.1:8787/dashboard`
- OBS Browser Source (`1920×1080`): `http://127.0.0.1:8787/overlay`
- AI Agent Setup: see [AI_SETUP.md](./AI_SETUP.md) & [llms.txt](./llms.txt)

## Credits

1. **果冻殿下** (`@badsong520`)
2. **Grok Bot**
3. **编程助手（Grok Build）**
4. **视觉设计**
