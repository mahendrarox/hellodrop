# One video per Drop

Part 1 runs offline on a computer with Node 22+ and FFmpeg 7+ including ffprobe, libx264, AAC, libwebp, zscale and tonemap. No cloud conversion or storage service is required. The same MP4 is for the HelloDrop feed, Instagram and TikTok.

Use a local upright MP4 or MOV of the actual restaurant dish. Check permission to use the footage and sound on all three channels. The tool keeps sound from the first audio track, including background sound. A silent clip stays silent. Use footage with no overlaid copy or prices. No text, logo or separate social cut is added.

Place the clip and a private brief outside the repository. Set start to the desired number of seconds from the beginning, including fractional seconds. Set rights to true only with permission. An example brief follows.

```json
{"rights":true,"start":2.2}
```

Run from the project root with a new output directory.

```sh
node scripts/drop-video.mjs ../dish.MOV ../brief.json ../review-01
```

- **feed.mp4** is a center crop to 720 × 1280, 30 fps, H.264 with AAC when audio exists. Keep food inside the central 9:16 area. HLG and PQ are tone-mapped to SDR BT.709. The cut runs for 10 seconds or the remaining whole frames if shorter, with a six-second minimum. It must be smaller than 4,000,000 bytes.
- **cover.webp** is a frame one third of the way into the finished clip. Studio creates its own cover from that point when you select the MP4.
- **review.json** records the start, duration and exact output hashes for private review. It does not grant publication rights.

In private staging Studio, use **Set up a Drop → Photo or video** to pick the prepared MP4. Aim for an upright H.264 MP4 of 10–15 seconds under 4 MB. The Studio ceiling is 20 seconds (up to 20.5 seconds is accepted to tolerate trim rounding) and 8,000,000 bytes inclusive, with a six-second minimum. The offline 10-second export preset stays smaller. Keep the source and all exports out of Git. Confirm framing, food color and sound on an iPhone, including a full muted loop, tap to unmute, mute again and poster fallback. Require restaurant confirmation and founder approval of the exact Drop before use. No posting or publication is automated.

### Private staging storage

The authenticated Studio picker sends videos over 4,000,000 bytes in two requests. Only a complete checked MP4 becomes selectable. A first part is single-use, expires after 15 minutes and is cleared on the next large upload. Playback uses the existing private endpoints and byte ranges. Photos keep their previous budget.

Candidate 018 follows 017. It raises only the video constraint in the Studio media table and adds private temporary storage for the first part. No bucket settings are involved. Require owner approval, backup and restore rehearsal before any hosted installation. Without 018 the old media remains readable and larger uploads fail visibly. Rollback refuses to strand oversized media or an active upload.

Run the codec check locally with `node --test tests/media/drop-video.mjs`. It requires an FFmpeg build with libx265 for temporary 10-bit test charts. It exercises rotation, silent footage, tone mapping and audio, then removes its fixtures.
