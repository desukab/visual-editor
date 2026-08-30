/**
 * Composition root for the Remotion Lambda render service.
 *
 * Reuses the app's exact DemoComposition (from the repo root `src/`) so what
 * you preview on-device is byte-for-byte what renders off-device (minus the
 * free-tier watermark). Render inputProps:
 *
 *   { editorState: EditorState; editMode: false; isPro: boolean }
 *
 *   - editorState comes from the app's persistence layer (Phase 0) and is
 *     self-contained - replaced images are embedded as data: URIs in
 *     `assetOverrides`, so no separate asset upload is needed.
 *   - editMode: false renders a finished video (no edit chrome / outlines).
 *   - isPro: false overlays a semi-transparent "VISUAL EDITOR" watermark and
 *     dims the frame - this is the free/Pro seam. Phase 3 wires real billing
 *     behind the same flag; for now the flag comes from the app's stored
 *     entitlement (`src/entitlements.ts`) and is forwarded verbatim here.
 */
import React from "react";
import {AbsoluteFill, Composition, useCurrentFrame} from "remotion";
import type {EditorState} from "../../src/types";
import {DemoComposition} from "../../src/Composition";

type RenderInput = {editorState: EditorState; editMode?: boolean; isPro?: boolean};

const Watermark: React.FC<{isPro: boolean}> = ({isPro}) => {
  const frame = useCurrentFrame();
  if (isPro) return null;
  const opacity = 0.35 + Math.sin(frame / 14) * 0.12;
  return (
    <AbsoluteFill style={{justifyContent: "center", alignItems: "center", pointerEvents: "none"}}>
      <div style={{position: "absolute", inset: 0, background: "radial-gradient(#0000 30%, #17182d73 100%)"}} />
      <div style={{fontSize: 84, opacity}}>VISUAL EDITOR</div>
    </AbsoluteFill>
  );
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="SimpleEditorDemo"
        component={RenderComposition}
        durationInFrames={240}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{editorState: {} as EditorState, editMode: false, isPro: false}}
      />
    </>
  );
};

const RenderComposition: React.FC<RenderInput> = ({editorState, editMode = false, isPro = false}) => {
  return (
    <AbsoluteFill>
      <DemoComposition editorState={editorState} editMode={editMode} />
      <Watermark isPro={isPro} />
    </AbsoluteFill>
  );
};
