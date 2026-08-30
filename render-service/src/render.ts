/**
 * Core render helpers for the Remotion Lambda render service.
 *
 * Marshals a request `{ editorState, isPro }` into a render of the app's exact
 * DemoComposition and reports its progress. The free/Pro watermark seam is
 * decided *inside* the composition (render-app.tsx reads `isPro` from
 * inputProps), so the service just forwards the flag.
 */
import type {AwsRegion} from "@remotion/lambda";

export const COMPOSITION_ID = "SimpleEditorDemo";
export const COMPOSITION_FPS = 30;
export const COMPOSITION_DURATION = 240; // frames

/** AWS region for the render. `us-east-1` is Remotion's default; override via REMOTION_REGION. */
export const REGION: AwsRegion =
  (process.env.REMOTION_REGION as AwsRegion | undefined) ?? "us-east-1";

export class RenderServiceError extends Error {}

/** Verifies the render-service env vars are present; throws a helpful error. */
export function checkConfig(): {serveUrl: string; functionName: string} {
  const serveUrl = process.env.REMOTION_SERVE_URL;
  const functionName = process.env.REMOTION_FUNCTION_NAME;
  if (!serveUrl || !functionName) {
    throw new RenderServiceError(
      "Render service not configured. Set REMOTION_SERVE_URL and REMOTION_FUNCTION_NAME " +
        "(and REMOTION_REGION) - see render-service/README.md.",
    );
  }
  return {serveUrl, functionName};
}
