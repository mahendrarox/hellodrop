# Private restaurant video preparation

Run locally on trusted restaurant footage with permission for the intended channels. Keep all inputs and outputs outside the checkout. Use Node 22 or newer, FFmpeg and ffprobe with libx264, libwebp, drawtext, fontconfig and DejaVu Sans. No provider login or network upload is needed.

Use one upright MP4 or MOV, up to 30 MB, with at least six seconds of clean footage after the chosen start. Check the actual portion, dish and packaging. Use footage with no embedded text, logos or prices. Both outputs are silent. Inspect their framing before uploading.

An example private brief follows. Use an accurate disclosure and short call to action. Copy uses printable ASCII. Choose a new output folder for each version.

```json
{
  "rights": true,
  "start": 0,
  "dish": "Biryani Test Tray",
  "location": "Prosper, TX",
  "disclosure": "HelloDrop  /  Private demo",
  "action": "Open the private test link"
}
```

```sh
node scripts/drop-video.mjs ../food.mp4 ../brief.json ../private-review-01
```

The website loop uses up to eight seconds. Its poster is taken one third of the way through. The social draft uses up to sixteen seconds plus a short still ending with the call to action. For publication, review the disclosure both on the video and beside the approved tracked link. Review the source and output hashes in review.json. This manifest records pending work and cannot authorize sharing. Require restaurant confirmation and founder sign-off on the exact assets and terms. Prepare a new version when they change.
