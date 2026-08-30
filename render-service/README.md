# Visual Editor - Render Service

Off-device video export for **Visual Editor** via `@remotion/lambda`.

Remotion cannot render an `.mp4` on-device on Android (it needs headless Chromium + FFmpeg,
and there is no Android platform target). So export is handled here - a small managed
Remotion service that turns a saved `EditorState` (from the app, via Phase 0 persistence)
into a finished 9:16 `.mp4`, then returns the file to the app.

## How it works

1. The app sends `{ editorState, isPro }` to this service (POST `/render/start`).
2. `renderMediaOnLambda` renders the app's *exact* `DemoComposition` (1080x1920, 30fps,
   240 frames) with `editMode: false` and the provided `editorState`.
3. Because Phase 0 stores replaced images as `data:` URIs inside `editorState.assetOverrides`,
   the request is **self-contained** - no separate asset upload round-trip.
4. If not Pro, a watermark is composited over the output (the free/Pro seam). The flag is
   forwarded into `inputProps`, so one deployed composition serves both tiers.
5. The app polls until done, then downloads the finished mp4
   (`downloadMedia` -> GET `/render/output`) and saves it to the gallery
   with `@capacitor/filesystem`.

## Prerequisites

- AWS credentials configured (`aws configure` / env vars) for the region you deploy to.
- `@remotion/lambda` requires a **Remotion commercial license** for production use.
- Confirm the `region` + `serveUrl` namespaces match your AWS setup.

## Deploy

**One command** (automates install + function deploy + site create, then prints the env vars):

```bash
export REMOTION_AUTH_TOKEN=<your-remotion-license-token>   # required for SSR/Lambda
aws configure                                               # or export your AWS keys
./deploy.sh                                                 # add --serve to also run the HTTP service
./deploy.sh --region eu-west-1                              # pick a region
```

Or do it manually:

```bash
npm install

# 1. Deploy the Lambda function (Chrome + ffmpeg preinstalled)
npx remotion lambda functions deploy

# 2. Create a Remotion site for the composition (serveUrl)
npx remotion lambda sites create src/render-app.tsx serve-public/visual-editor
```

Note the `bucketName` / `serveUrl` / `functionName` from the output and set them as
`REMOTION_REGION`, `REMOTION_SERVE_URL`, `REMOTION_FUNCTION_NAME` env vars when running
the service.

> **Static assets:** `DemoComposition`'s default image uses `staticFile("demo-grid.svg")`.
> Copy the repo root `public/` folder's SVG into the site's public dir so defaults render
> when an element has no override. (Replaced images are data URIs, so only un-replaced
> defaults need the static file.)

## Run the HTTP service

```bash
REMOTION_SERVE_URL=... REMOTION_FUNCTION_NAME=... REMOTION_REGION=us-east-1 npm run serve
# listens on :8787 (override with PORT)
```

### API

```text
POST /render/start   { editorState, isPro }          -> 201 { renderId, bucketName, codec }
GET  /render?renderId&bucketName                     -> 200 { done, overallProgress, error? }
GET  /render/output?renderId&bucketName              -> 200 video/mp4 (attachment) | 409 not ready
GET  /health                                         -> 200 { ok }
```

Example (start -> poll -> download):

```jsonc
// POST /render/start
{ "editorState": { /* full EditorState from persistence */ }, "isPro": false }
// 201
{ "renderId": "abc123", "bucketName": "remotion-render-xxxx", "codec": "h264" }

// GET /render?renderId=abc123&bucketName=remotion-render-xxxx
{ "done": true, "overallProgress": 1 }
```

## Render one project (CLI)

```bash
REMOTION_SERVE_URL=... REMOTION_FUNCTION_NAME=... npm run render -- ./path/to/state.json [--pro]
# add WAIT=1 to block until done; the listed curl command fetches the mp4
```

## The free/Pro seam

`isPro` is the single gate at the render boundary: `false` -> watermark + (later) quota,
`true` -> clean render. The app stores the free/Pro flag in `src/entitlements.ts`;
Phase 3 wires real billing behind that seam, and the app forwards it verbatim here.

## License note

This service renders the composition that lives in the forked MIT repo
(`adonis-cyril/simple-chatgpt-claude-video-editor`). Remotion itself requires a commercial
license for SSR/Lambda production use. Budget for both before shipping to paying users.
