import React, { useEffect, useRef, useState } from "react";

/**
 * Auto Watermarker – MVP (client‑side, $0 hosting)
 * -------------------------------------------------
 * • Upload base image (PNG/JPG/WebP)
 * • Add watermark (text or logo image)
 * • Controls: position, drag, opacity, scale, rotation, padding
 * • Export: PNG or JPEG (quality slider)
 * • 100% client-side using <canvas>, no backend required
 *
 * How to use in Vite:
 *   1) npm create vite@latest auto-watermarker -- --template react
 *   2) cd auto-watermarker && npm i && npm i classnames
 *   3) replace src/App.jsx with this file’s default export (or paste component into App.jsx)
 *   4) npm run dev
 */

const POSITIONS = [
  { id: "bottom-right", label: "Bottom Right" },
  { id: "bottom-left", label: "Bottom Left" },
  { id: "top-right", label: "Top Right" },
  { id: "top-left", label: "Top Left" },
  { id: "center", label: "Center" },
  { id: "custom", label: "Custom (drag)" },
];

function useImageObject() {
  const [src, setSrc] = useState(null);
  const [img, setImg] = useState(null);

  useEffect(() => {
    if (!src) return;
    const image = new Image();
    image.crossOrigin = "anonymous"; // allow drawing external images when possible
    image.onload = () => setImg(image);
    image.onerror = () => setImg(null);
    image.src = src;
    return () => setImg(null);
  }, [src]);

  return { src, setSrc, img };
}

export default function App() {
  // Base image
  const base = useImageObject();

  // Watermark image (optional) – if null, we use text watermark
  const logo = useImageObject();

  // Canvas refs
  const canvasRef = useRef(null);
  const containerRef = useRef(null);

  // Controls
  const [mode, setMode] = useState("text"); // 'text' | 'logo'
  const [wmText, setWmText] = useState("© Your Name");
  const [fontFamily, setFontFamily] = useState("Inter, system-ui, sans-serif");
  const [fontWeight, setFontWeight] = useState(600);
  const [fontSize, setFontSize] = useState(42); // in px (relative, scaled)
  const [opacity, setOpacity] = useState(0.35);
  const [rotation, setRotation] = useState(0); // degrees
  const [scale, setScale] = useState(1); // relative
  const [padding, setPadding] = useState(24); // px from edges
  const [position, setPosition] = useState("bottom-right");
  const [repeatTiled, setRepeatTiled] = useState(false);

  // Custom (drag) state, in base image pixel coords
  const [customXY, setCustomXY] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  // Export
  const [format, setFormat] = useState("png");
  const [jpegQuality, setJpegQuality] = useState(0.92);

  // Preview DPI handling
  const [previewMax, setPreviewMax] = useState(1024); // px longest edge for preview (export uses full)

  // Helpers to load files
  const onPickFile = (file, setter) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => setter(e.target.result);
    reader.readAsDataURL(file);
  };

  const draw = (fullRes = false) => {
    const canvas = canvasRef.current;
    if (!canvas || !base.img) return;

    const ctx = canvas.getContext("2d");

    // Determine target size (preview vs full export)
    const bw = base.img.naturalWidth;
    const bh = base.img.naturalHeight;

    let targetW = bw;
    let targetH = bh;

    if (!fullRes) {
      // Fit to previewMax keeping aspect
      if (bw >= bh && bw > previewMax) {
        targetW = previewMax;
        targetH = Math.round((bh / bw) * previewMax);
      } else if (bh > bw && bh > previewMax) {
        targetH = previewMax;
        targetW = Math.round((bw / bh) * previewMax);
      }
    }

    // Handle device pixel ratio for crisp preview
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(targetW * dpr);
    canvas.height = Math.round(targetH * dpr);
    canvas.style.width = `${targetW}px`;
    canvas.style.height = `${targetH}px`;

    // Draw base image scaled to target
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(base.img, 0, 0, targetW, targetH);

    // Compose watermark
    ctx.globalAlpha = opacity;

    const placeOnce = (x, y, w, h, drawFn) => {
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.translate(-(x + w / 2), -(y + h / 2));
      drawFn(x, y, w, h);
      ctx.restore();
    };

    const drawWatermarkUnit = (x, y, maxW) => {
      if (mode === "logo" && logo.img) {
        const w = Math.min(logo.img.naturalWidth * scale, maxW);
        const aspect = logo.img.naturalHeight / logo.img.naturalWidth;
        const h = w * aspect;
        placeOnce(x, y, w, h, (dx, dy, dw, dh) => {
          ctx.drawImage(logo.img, dx, dy, dw, dh);
        });
        return { w, h };
      } else {
        // text watermark
        const size = fontSize * scale;
        ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
        ctx.textBaseline = "top";
        const metrics = ctx.measureText(wmText);
        const w = Math.min(metrics.width, maxW);
        // simple line (no wrap); advanced: implement wrapping if needed
        const h = size * 1.25;
        placeOnce(x, y, w, h, (dx, dy) => {
          ctx.fillStyle = "#000";
          ctx.shadowColor = "rgba(255,255,255,0.35)";
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillText(wmText, dx, dy);
        });
        return { w, h };
      }
    };

    const placeByPosition = () => {
      const maxW = targetW * 0.9; // safety cap

      if (position === "custom") {
        const { w, h } = drawWatermarkUnit(customXY.x, customXY.y, maxW);
        return;
      }

      if (repeatTiled) {
        // tile watermark across the image
        const unit = drawWatermarkUnit(-9999, -9999, maxW); // measure once offscreen
        const stepX = (unit?.w || 200) + 64;
        const stepY = (unit?.h || 80) + 64;
        for (let y = padding; y < targetH - padding; y += stepY) {
          for (let x = padding; x < targetW - padding; x += stepX) {
            drawWatermarkUnit(x, y, maxW);
          }
        }
        return;
      }

      // single placement
      const sample = drawWatermarkUnit(-9999, -9999, maxW);
      const w = sample?.w || 200;
      const h = sample?.h || 80;

      const coords = {
        "bottom-right": {
          x: targetW - w - padding,
          y: targetH - h - padding,
        },
        "bottom-left": { x: padding, y: targetH - h - padding },
        "top-right": { x: targetW - w - padding, y: padding },
        "top-left": { x: padding, y: padding },
        center: { x: targetW / 2 - w / 2, y: targetH / 2 - h / 2 },
      }[position];

      drawWatermarkUnit(coords.x, coords.y, maxW);
    };

    placeByPosition();

    ctx.restore();
  };

  // Redraw on relevant changes
  useEffect(() => {
    draw(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    base.img,
    logo.img,
    mode,
    wmText,
    fontFamily,
    fontWeight,
    fontSize,
    opacity,
    rotation,
    scale,
    padding,
    position,
    repeatTiled,
    previewMax,
    customXY.x,
    customXY.y,
  ]);

  // Drag logic for custom placement
  useEffect(() => {
    if (position !== "custom") return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleDown = (e) => {
      setDragging(true);
    };
    const handleUp = () => setDragging(false);
    const handleMove = (e) => {
      if (!dragging) return;
      const rect = canvas.getBoundingClientRect();
      const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
      const y = (e.touches ? e.touches[0].clientY : e.clientY) - rect.top;
      setCustomXY({ x: Math.max(0, x), y: Math.max(0, y) });
    };

    canvas.addEventListener("mousedown", handleDown);
    canvas.addEventListener("touchstart", handleDown, { passive: true });
    window.addEventListener("mouseup", handleUp);
    window.addEventListener("touchend", handleUp);
    window.addEventListener("mousemove", handleMove);
    window.addEventListener("touchmove", handleMove, { passive: true });
    return () => {
      canvas.removeEventListener("mousedown", handleDown);
      canvas.removeEventListener("touchstart", handleDown);
      window.removeEventListener("mouseup", handleUp);
      window.removeEventListener("touchend", handleUp);
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("touchmove", handleMove);
    };
  }, [position, dragging]);

  const handleDownload = async () => {
    if (!base.img) return;
    // Render at full resolution into an offscreen canvas
    const off = document.createElement("canvas");
    const bw = base.img.naturalWidth;
    const bh = base.img.naturalHeight;
    off.width = bw;
    off.height = bh;

    // Temporarily switch previewMax to full size drawing values
    const prev = previewMax;
    setPreviewMax(Math.max(bw, bh));
    // draw using current settings but fullRes path
    const prevRef = canvasRef.current;
    canvasRef.current = off; // hack: reuse draw()
    draw(true);
    canvasRef.current = prevRef;
    setPreviewMax(prev);

    // Export
    if (format === "png") {
      const url = off.toDataURL("image/png");
      triggerDownload(url, makeFileName("png"));
    } else {
      const url = off.toDataURL("image/jpeg", jpegQuality);
      triggerDownload(url, makeFileName("jpg"));
    }
  };

  const makeFileName = (ext) => {
    const name = (base.src && base.src.split("/").pop()) || "image";
    return `${stripExt(name)}-watermarked.${ext}`;
  };

  const stripExt = (n) => (n.includes(".") ? n.substring(0, n.lastIndexOf(".")) : n);

  const triggerDownload = (url, filename) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="min-h-screen w-full bg-neutral-950 text-neutral-100">
      <header className="px-6 py-4 border-b border-neutral-800 flex items-center justify-between sticky top-0 bg-neutral-950/80 backdrop-blur">
        <div className="flex items-center gap-3">
          <span className="text-xl">💧</span>
          <h1 className="text-lg font-semibold tracking-tight">Auto Watermarker – MVP</h1>
        </div>
        <div className="flex items-center gap-3">
          <label className="hidden sm:block text-sm opacity-70">Preview max</label>
          <input
            type="range"
            min={512}
            max={2048}
            step={64}
            value={previewMax}
            onChange={(e) => setPreviewMax(parseInt(e.target.value))}
          />
          <span className="w-16 text-right text-sm tabular-nums">{previewMax}px</span>
        </div>
      </header>

      <main className="grid grid-cols-1 lg:grid-cols-[380px,1fr] gap-6 p-6">
        {/* Sidebar Controls */}
        <aside className="bg-neutral-900/50 border border-neutral-800 rounded-2xl p-4 space-y-6 h-max sticky top-[76px]">
          {/* Base image uploader */}
          <section className="space-y-2">
            <h2 className="font-semibold">1) Base Image</h2>
            <div className="flex gap-2 items-center">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => onPickFile(e.target.files?.[0], base.setSrc)}
              />
            </div>
            {!base.img && (
              <p className="text-xs opacity-70">Upload a PNG/JPG/WebP. Nothing leaves your browser.</p>
            )}
          </section>

          {/* Watermark mode */}
          <section className="space-y-2">
            <h2 className="font-semibold">2) Watermark</h2>
            <div className="flex gap-2">
              <button
                className={`px-3 py-1 rounded-lg border ${
                  mode === "text" ? "bg-neutral-200 text-neutral-900" : "border-neutral-700"
                }`}
                onClick={() => setMode("text")}
              >
                Text
              </button>
              <button
                className={`px-3 py-1 rounded-lg border ${
                  mode === "logo" ? "bg-neutral-200 text-neutral-900" : "border-neutral-700"
                }`}
                onClick={() => setMode("logo")}
              >
                Logo
              </button>
            </div>

            {mode === "text" ? (
              <div className="space-y-2">
                <input
                  type="text"
                  value={wmText}
                  onChange={(e) => setWmText(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-950 border border-neutral-700 rounded-lg"
                  placeholder="© Your Name"
                />
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs opacity-70">Font size</label>
                  <input
                    type="range"
                    min={8}
                    max={160}
                    step={1}
                    value={fontSize}
                    onChange={(e) => setFontSize(parseInt(e.target.value))}
                  />
                  <label className="text-xs opacity-70">Weight</label>
                  <input
                    type="range"
                    min={100}
                    max={900}
                    step={50}
                    value={fontWeight}
                    onChange={(e) => setFontWeight(parseInt(e.target.value))}
                  />
                  <label className="text-xs opacity-70">Font</label>
                  <select
                    className="col-span-1 px-2 py-1 bg-neutral-950 border border-neutral-700 rounded-lg"
                    value={fontFamily}
                    onChange={(e) => setFontFamily(e.target.value)}
                  >
                    <option>Inter, system-ui, sans-serif</option>
                    <option>Arial, Helvetica, sans-serif</option>
                    <option>Georgia, serif</option>
                    <option>Courier New, monospace</option>
                  </select>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => onPickFile(e.target.files?.[0], logo.setSrc)}
                />
                {!logo.img && (
                  <p className="text-xs opacity-70">Upload a small transparent PNG for best results.</p>
                )}
              </div>
            )}
          </section>

          {/* Controls */}
          <section className="space-y-2">
            <h2 className="font-semibold">3) Controls</h2>
            <div className="grid grid-cols-2 gap-2 items-center text-sm">
              <label className="text-xs opacity-70">Opacity</label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={opacity}
                onChange={(e) => setOpacity(parseFloat(e.target.value))}
              />

              <label className="text-xs opacity-70">Scale</label>
              <input
                type="range"
                min={0.1}
                max={4}
                step={0.05}
                value={scale}
                onChange={(e) => setScale(parseFloat(e.target.value))}
              />

              <label className="text-xs opacity-70">Rotation</label>
              <input
                type="range"
                min={-180}
                max={180}
                step={1}
                value={rotation}
                onChange={(e) => setRotation(parseFloat(e.target.value))}
              />

              <label className="text-xs opacity-70">Padding</label>
              <input
                type="range"
                min={0}
                max={256}
                step={1}
                value={padding}
                onChange={(e) => setPadding(parseInt(e.target.value))}
              />

              <label className="text-xs opacity-70">Position</label>
              <select
                className="px-2 py-1 bg-neutral-950 border border-neutral-700 rounded-lg"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
              >
                {POSITIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              <label className="text-xs opacity-70">Tile across</label>
              <input
                type="checkbox"
                checked={repeatTiled}
                onChange={(e) => setRepeatTiled(e.target.checked)}
              />
            </div>
          </section>

          {/* Export */}
          <section className="space-y-2">
            <h2 className="font-semibold">4) Export</h2>
            <div className="grid grid-cols-2 gap-2 items-center">
              <label className="text-xs opacity-70">Format</label>
              <select
                className="px-2 py-1 bg-neutral-950 border border-neutral-700 rounded-lg"
                value={format}
                onChange={(e) => setFormat(e.target.value)}
              >
                <option value="png">PNG (transparent safe)</option>
                <option value="jpg">JPEG</option>
              </select>
              {format === "jpg" && (
                <>
                  <label className="text-xs opacity-70">JPEG quality</label>
                  <input
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.01}
                    value={jpegQuality}
                    onChange={(e) => setJpegQuality(parseFloat(e.target.value))}
                  />
                </>
              )}
              <button
                onClick={handleDownload}
                disabled={!base.img}
                className="col-span-2 mt-2 w-full px-4 py-2 rounded-xl bg-sky-300 text-neutral-900 font-semibold disabled:opacity-50"
              >
                Download watermarked image
              </button>
              {!base.img && (
                <p className="col-span-2 text-xs opacity-70">Upload a base image to enable export.</p>
              )}
            </div>
          </section>

          <section className="pt-2 border-t border-neutral-800 text-xs opacity-70">
            <p>
              Privacy: all processing is local in your browser. No files are uploaded to any server.
            </p>
          </section>
        </aside>

        {/* Canvas Preview */}
        <section ref={containerRef} className="flex items-center justify-center">
          <div className="w-full max-w-full overflow-auto rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
            {!base.img ? (
              <div className="h-[360px] grid place-items-center text-neutral-400">
                <p>Upload an image to start…</p>
              </div>
            ) : (
              <div className="w-full flex items-center justify-center">
                <canvas ref={canvasRef} className="rounded-lg shadow-lg" />
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="p-6 text-center text-xs opacity-60">
        Built with ♥ for creators. Consider adding a small Ko‑fi link for donations.
      </footer>
    </div>
  );
}
