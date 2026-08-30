/**
 * Client for the Remotion Lambda render service (render-service/).
 *
 * Renders the current EditorState off-device (Remotion cannot render mp4 on
 * Android) and hands the finished file back to the app:
 *   - web: triggers a browser download of visual-editor.mp4
 *   - native (Capacitor): saves to the app's Documents directory
 *
 * The render service URL comes from `window.VISUAL_EDITOR_RENDER_URL` or the
 * `VITE_RENDER_SERVICE_URL` build env. If neither is set, export is reported as
 * "unconfigured" and the UI shows a hint instead of failing.
 */
import type {EditorState} from "./types";
import {Capacitor} from "@capacitor/core";

export type ExportResult =
  | {ok: true; url: string; native: boolean}
  | {ok: false; reason: "unconfigured" | "quota" | "error" | "cancelled"; message?: string};

export function renderServiceUrl(): string | null {
  const fromWindow = (window as unknown as {VISUAL_EDITOR_RENDER_URL?: string}).VISUAL_EDITOR_RENDER_URL;
  if (fromWindow) return fromWindow.replace(/\/$/, "");
  const env = (import.meta as {env?: Record<string, string | undefined>}).env?.VITE_RENDER_SERVICE_URL;
  return env ? env.replace(/\/$/, "") : null;
}

type RenderStarted = {renderId: string; bucketName: string};

async function startRender(base: string, editorState: EditorState, isPro: boolean): Promise<RenderStarted> {
  const response = await fetch(`${base}/render/start`, {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({editorState, isPro}),
  });
  if (!response.ok) throw new Error(`render start failed: ${await response.text()}`);
  const body = (await response.json()) as RenderStarted;
  return body;
}

async function pollRender(
  base: string,
  {renderId, bucketName}: RenderStarted,
  onProgress: (progress: number) => void
): Promise<void> {
  while (true) {
    const response = await fetch(`${base}/render?renderId=${encodeURIComponent(renderId)}&bucketName=${encodeURIComponent(bucketName)}`);
    if (!response.ok) throw new Error(`render poll failed: ${await response.text()}`);
    const body = (await response.json()) as {done: boolean; overallProgress: number; error?: string};
    if (body.error) throw new Error(body.error);
    onProgress(body.overallProgress);
    if (body.done) return;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

async function saveVideoNative(blob: Blob): Promise<string> {
  const {Filesystem, Directory} = await import("@capacitor/filesystem");
  const base64 = await blobToBase64(blob);
  // Data URI: data:video/mp4;base64,<data> -> strip the prefix for writeFile.
  const payload = base64.slice(base64.indexOf(",") + 1);
  const name = `visual-editor-${Date.now()}.mp4`;
  const result = await Filesystem.writeFile({
    path: name,
    data: payload,
    directory: Directory.Documents,
    recursive: true,
  });
  return result.uri;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function triggerBrowserDownload(blob: Blob, filename: string): string {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  return url;
}

/**
 * Render `editorState` via the service and save the result.
 *
 * `entitlement` drives the free/Pro seam: free tiers forward `isPro:false` (the
 * service watermarks the output) and are capped by the quota in entitlements.ts.
 */
export async function exportVideo(
  editorState: EditorState,
  entitlement: {isPro: boolean; renderedOut: boolean},
  onProgress: (progress: number) => void,
  signal?: AbortSignal
): Promise<ExportResult> {
  const base = renderServiceUrl();
  if (!base) return {ok: false, reason: "unconfigured"};
  if (entitlement.renderedOut) return {ok: false, reason: "quota"};

  try {
    onProgress(0);
    const started = await startRender(base, editorState, entitlement.isPro);
    await pollRender(base, started, onProgress);
    if (signal?.aborted) return {ok: false, reason: "cancelled"};

    onProgress(1);
    const response = await fetch(
      `${base}/render/output?renderId=${encodeURIComponent(started.renderId)}&bucketName=${encodeURIComponent(started.bucketName)}`
    );
    if (!response.ok) throw new Error(`render output failed: ${await response.text()}`);
    const blob = await response.blob();

    if (Capacitor.isNativePlatform()) {
      const uri = await saveVideoNative(blob);
      return {ok: true, url: uri, native: true};
    }
    const url = triggerBrowserDownload(blob, "visual-editor.mp4");
    return {ok: true, url, native: false};
  } catch (error) {
    return {ok: false, reason: "error", message: String((error as Error)?.message ?? error)};
  }
}
