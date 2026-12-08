// Dev-only hooks the web app puts on window (see apps/web/src/components/editor/Overlay.tsx).
interface Window {
  __brownoutOverlay?: { fps: number; dots: number; drawMs: number };
}
