/**
 * Thin HTTP service the Visual Editor app calls to render a project to mp4.
 *
 * Routes:
 *   POST /render/start   { editorState, isPro } -> 201 { renderId, bucketName, codec }
 *   GET  /render?renderId&bucketName   -> 200 { done, progress, error? }
 *   GET  /render/output?renderId&bucketName -> streams the finished mp4 (attachment)
 *   GET  /health -> ok
 *
 * Flow (app side):
 *   1. POST /render/start with the self-contained EditorState + entitlement flag.
 *   2. Poll GET /render until `done:true`.
 *   3. GET /render/output and save the bytes via @capacitor/filesystem
 *      (or open the served URL for a browser download).
 *
 * The finished mp4 is fetched with `downloadMedia` (@remotion/lambda), which
 * handles the render's S3 key resolution internally, then streamed to the client.
 *
 * Run:  REMOTION_REGION=us-east-1 REMOTION_SERVE_URL=... REMOTION_FUNCTION_NAME=... \
 *       npm run serve
 */
import {createServer} from "node:http";
import {mkdtempSync, createReadStream, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {downloadMedia, getRenderProgress, renderMediaOnLambda} from "@remotion/lambda";
import {COMPOSITION_ID, REGION, checkConfig} from "./render.js";

const PORT = Number(process.env.PORT ?? 8787);
const FUNCTION_NAME = process.env.REMOTION_FUNCTION_NAME;

function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(Buffer.from(c)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function json(res: import("node:http").ServerResponse, status: number, value: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(value));
}

const server = createServer(async (req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  if (req.method === "OPTIONS") return res.end();

  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  try {
    if (req.method === "GET" && url.pathname === "/health") return json(res, 200, {ok: true});

    // --- Start a render ------------------------------------------------------
    if (req.method === "POST" && url.pathname === "/render/start") {
      checkConfig();
      const body = JSON.parse(await readBody(req)) as {
        editorState: unknown;
        isPro?: boolean;
      };
      if (!body?.editorState) return json(res, 400, {error: "editorState required"});

      const {renderId, bucketName} = await renderMediaOnLambda({
        region: REGION,
        functionName: FUNCTION_NAME!,
        serveUrl: process.env.REMOTION_SERVE_URL!,
        composition: COMPOSITION_ID,
        codec: "h264",
        colorSpace: "bt709",
        inputProps: {
          editorState: body.editorState,
          editMode: false,
          isPro: body.isPro ?? false,
        },
        downloadBehavior: {type: "download", fileName: "visual-editor.mp4"},
        framesPerLambda: 240,
      });
      return json(res, 201, {renderId, bucketName, codec: "h264"});
    }

    // --- Poll render progress ------------------------------------------------
    if (req.method === "GET" && url.pathname === "/render") {
      const renderId = url.searchParams.get("renderId");
      const bucketName = url.searchParams.get("bucketName");
      if (!renderId || !bucketName) return json(res, 400, {error: "renderId + bucketName required"});

      const progress = await getRenderProgress({
        region: REGION,
        functionName: FUNCTION_NAME!,
        renderId,
        bucketName,
      });
      if (progress.fatalErrorEncountered) {
        return json(res, 200, {
          done: true,
          error: String(progress.errors?.[0] ?? "render failed"),
        });
      }
      // Overall progress >= 1 is Remotion's done signal.
      return json(res, 200, {done: progress.overallProgress >= 1, overallProgress: progress.overallProgress});
    }

    // --- Stream finished mp4 -------------------------------------------------
    if (req.method === "GET" && url.pathname === "/render/output") {
      const renderId = url.searchParams.get("renderId");
      const bucketName = url.searchParams.get("bucketName");
      if (!renderId || !bucketName) return json(res, 400, {error: "renderId + bucketName required"});

      // downloadMedia resolves the render's S3 output internally and writes it
      // to a temp file; we stream that file to the client as an attachment.
      const dir = mkdtempSync(join(tmpdir(), "visual-editor-"));
      const outPath = join(dir, "visual-editor.mp4");
      const {sizeInBytes} = await downloadMedia({
        region: REGION,
        renderId,
        bucketName,
        outPath,
      });

      res.statusCode = 200;
      res.setHeader("content-type", "video/mp4");
      res.setHeader("content-length", String(sizeInBytes));
      res.setHeader("content-disposition", 'attachment; filename="visual-editor.mp4"');
      const stream = createReadStream(outPath);
      stream.on("error", (error) => {
        console.error("[render-service] stream error", error);
        res.destroy(error);
      });
      res.on("close", () => rmSync(dir, {recursive: true, force: true}));
      stream.pipe(res);
      return;
    }

    json(res, 404, {error: "not found"});
  } catch (error) {
    const message = String((error as Error)?.message ?? error);
    console.error("[render-service]", message);
    json(res, 500, {error: message});
  }
});

server.listen(PORT, () => {
  console.log(`[render-service] listening on :${PORT} (region ${REGION})`);
  console.log("  POST /render/start - GET /render?renderId&bucketName - GET /render/output?...");
});
