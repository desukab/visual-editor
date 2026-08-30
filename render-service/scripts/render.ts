/**
 * CLI: render a saved EditorState JSON to an mp4 via the render service.
 *
 *   REMOTION_SERVE_URL=... REMOTION_FUNCTION_NAME=... REMOTION_REGION=... \
 *     npm run render -- ./path/to/state.json [--pro]
 *
 * Reads a state file (what the app persists to `ve:state` / a project export)
 * and kicks off a Lambda render against the deployed composition.
 */
import {readFileSync} from "node:fs";
import {renderMediaOnLambda, getRenderProgress} from "@remotion/lambda";
import type {EditorState} from "../../src/types";
import {REGION, COMPOSITION_ID, checkConfig} from "../src/render.js";

async function main(): Promise<void> {
  const {serveUrl, functionName} = checkConfig();

  const file = process.argv[2];
  const isPro = process.argv.includes("--pro");
  if (!file) {
    console.error("usage: npm run render -- <state.json> [--pro]");
    process.exit(1);
  }

  const editorState = JSON.parse(readFileSync(file, "utf8")) as EditorState;

  console.log(`Rendering ${COMPOSITION_ID} (isPro=${isPro}) from ${file} -> ${REGION}`);

  const {renderId, bucketName} = await renderMediaOnLambda({
    region: REGION,
    functionName,
    serveUrl,
    composition: COMPOSITION_ID,
    codec: "h264",
    colorSpace: "bt709",
    inputProps: {editorState, editMode: false, isPro},
    downloadBehavior: {type: "download", fileName: "visual-editor.mp4"},
    framesPerLambda: 240,
  });

  console.log(`started render ${renderId} (bucket ${bucketName})`);
  console.log("poll:  GET /render?renderId=%s&bucketName=%s", renderId, bucketName);
  console.log("saved: curl -o visual-editor.mp4 \"/render/output?renderId=%s&bucketName=%s\"", renderId, bucketName);

  // Convenience: poll to completion if the caller wants to block.
  if (process.env.WAIT === "1") {
    while (true) {
      const p = await getRenderProgress({region: REGION, functionName, renderId, bucketName});
      process.stdout.write(`\rprogress: ${(p.overallProgress * 100).toFixed(1)}%`);
      if (p.overallProgress >= 1) {
        process.stdout.write("\ndone [ok]\n");
        break;
      }
      if (p.fatalErrorEncountered) {
        process.stdout.write(`\nfailed: ${String(p.errors?.[0] ?? "unknown")}\n`);
        process.exit(1);
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
