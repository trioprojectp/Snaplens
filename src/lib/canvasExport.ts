import type { Annotation, CropRect } from "../types/snaplens";

export function drawAnnotationOnContext(
  ctx: CanvasRenderingContext2D,
  ann: Annotation,
  baseCanvas?: HTMLCanvasElement | HTMLImageElement
) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (ann.kind === "pen" || ann.kind === "highlighter") {
    if (ann.points.length < 2) {
      ctx.restore();
      return;
    }
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.size;
    if (ann.kind === "highlighter") {
      ctx.globalAlpha = 0.36;
      ctx.lineCap = "butt";
      ctx.globalCompositeOperation = "multiply";
    }
    ctx.beginPath();
    ctx.moveTo(ann.points[0].x, ann.points[0].y);
    for (let i = 1; i < ann.points.length; i++) {
      ctx.lineTo(ann.points[i].x, ann.points[i].y);
    }
    ctx.stroke();
  } else if (ann.kind === "rect") {
    const x = Math.min(ann.x1, ann.x2);
    const y = Math.min(ann.y1, ann.y2);
    const w = Math.abs(ann.x2 - ann.x1);
    const h = Math.abs(ann.y2 - ann.y1);
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.size;
    if (ann.fill) {
      ctx.fillStyle = ann.color;
      ctx.globalAlpha = 0.2;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.strokeRect(x, y, w, h);
  } else if (ann.kind === "ellipse") {
    const cx = (ann.x1 + ann.x2) / 2;
    const cy = (ann.y1 + ann.y2) / 2;
    const rx = Math.abs(ann.x2 - ann.x1) / 2;
    const ry = Math.abs(ann.y2 - ann.y1) / 2;
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.size;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    if (ann.fill) {
      ctx.fillStyle = ann.color;
      ctx.globalAlpha = 0.2;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.stroke();
  } else if (ann.kind === "line" || ann.kind === "arrow") {
    ctx.strokeStyle = ann.color;
    ctx.fillStyle = ann.color;
    ctx.lineWidth = ann.size;
    ctx.beginPath();
    ctx.moveTo(ann.x1, ann.y1);
    ctx.lineTo(ann.x2, ann.y2);
    ctx.stroke();

    if (ann.kind === "arrow") {
      const angle = Math.atan2(ann.y2 - ann.y1, ann.x2 - ann.x1);
      const headLen = Math.max(12, ann.size * 4);
      ctx.beginPath();
      ctx.moveTo(ann.x2, ann.y2);
      ctx.lineTo(
        ann.x2 - headLen * Math.cos(angle - Math.PI / 6),
        ann.y2 - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.lineTo(
        ann.x2 - headLen * Math.cos(angle + Math.PI / 6),
        ann.y2 - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.closePath();
      ctx.fill();
    }
  } else if (ann.kind === "text") {
    ctx.font = `600 ${ann.fontSize}px "Inter", "Segoe UI", system-ui, sans-serif`;
    ctx.textBaseline = "top";
    const lines = ann.text.split("\n");
    const lineHeight = ann.fontSize * 1.25;
    if (ann.bgPill) {
      const maxW = Math.max(
        ...lines.map((line) => ctx.measureText(line || " ").width)
      );
      const padX = 8;
      const padY = 4;
      ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
      roundRect(
        ctx,
        ann.x - padX,
        ann.y - padY,
        maxW + padX * 2,
        lines.length * lineHeight + padY * 2,
        6
      );
      ctx.fill();
    }
    ctx.fillStyle = ann.color;
    lines.forEach((line, idx) => {
      ctx.fillText(line, ann.x, ann.y + idx * lineHeight);
    });
  } else if (ann.kind === "redact") {
    const rx = Math.max(0, Math.floor(ann.x));
    const ry = Math.max(0, Math.floor(ann.y));
    const rw = Math.max(1, Math.floor(ann.width));
    const rh = Math.max(1, Math.floor(ann.height));

    if (ann.style === "blackout" || !baseCanvas) {
      ctx.fillStyle = "#0b0f17";
      ctx.fillRect(rx, ry, rw, rh);
    } else if (ann.style === "pixelate") {
      const block = 12;
      const smallW = Math.max(1, Math.ceil(rw / block));
      const smallH = Math.max(1, Math.ceil(rh / block));
      const off = document.createElement("canvas");
      off.width = smallW;
      off.height = smallH;
      const octx = off.getContext("2d");
      if (octx) {
        octx.imageSmoothingEnabled = true;
        octx.drawImage(baseCanvas, rx, ry, rw, rh, 0, 0, smallW, smallH);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, 0, 0, smallW, smallH, rx, ry, rw, rh);
      }
    } else if (ann.style === "blur") {
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.filter = "blur(14px)";
      ctx.drawImage(baseCanvas, 0, 0);
      ctx.filter = "none";
      ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
      ctx.fillRect(rx, ry, rw, rh);
    }
  }

  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Flattens base image + annotations + optional crop into a crisp PNG data URL. */
export async function flattenImageToDataUrl(
  imageDataUrl: string,
  annotations: Annotation[],
  crop?: CropRect | null
): Promise<string> {
  const img = await loadHtmlImage(imageDataUrl);
  const full = document.createElement("canvas");
  full.width = img.naturalWidth;
  full.height = img.naturalHeight;
  const fctx = full.getContext("2d");
  if (!fctx) throw new Error("Canvas 2D context unavailable.");
  fctx.drawImage(img, 0, 0);

  for (const ann of annotations) {
    drawAnnotationOnContext(fctx, ann, img);
  }

  if (!crop) {
    return full.toDataURL("image/png");
  }

  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(crop.width));
  out.height = Math.max(1, Math.round(crop.height));
  const octx = out.getContext("2d");
  if (!octx) throw new Error("Canvas 2D context unavailable.");
  octx.drawImage(
    full,
    Math.round(crop.x),
    Math.round(crop.y),
    out.width,
    out.height,
    0,
    0,
    out.width,
    out.height
  );
  return out.toDataURL("image/png");
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image data."));
    img.src = src;
  });
}

export function hitTestAnnotation(ann: Annotation, x: number, y: number): boolean {
  const pad = 10;
  if (ann.kind === "pen" || ann.kind === "highlighter") {
    return ann.points.some(
      (p) => Math.hypot(p.x - x, p.y - y) <= Math.max(pad, ann.size)
    );
  }
  if (ann.kind === "rect" || ann.kind === "ellipse") {
    const minX = Math.min(ann.x1, ann.x2) - pad;
    const maxX = Math.max(ann.x1, ann.x2) + pad;
    const minY = Math.min(ann.y1, ann.y2) - pad;
    const maxY = Math.max(ann.y1, ann.y2) + pad;
    return x >= minX && x <= maxX && y >= minY && y <= maxY;
  }
  if (ann.kind === "line" || ann.kind === "arrow") {
    const dx = ann.x2 - ann.x1;
    const dy = ann.y2 - ann.y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1) return Math.hypot(x - ann.x1, y - ann.y1) <= pad;
    const t = Math.max(0, Math.min(1, ((x - ann.x1) * dx + (y - ann.y1) * dy) / lenSq));
    const px = ann.x1 + t * dx;
    const py = ann.y1 + t * dy;
    return Math.hypot(x - px, y - py) <= Math.max(pad, ann.size + 4);
  }
  if (ann.kind === "text") {
    const w = Math.max(60, ann.text.length * ann.fontSize * 0.6);
    const h = ann.text.split("\n").length * ann.fontSize * 1.4;
    return x >= ann.x - pad && x <= ann.x + w + pad && y >= ann.y - pad && y <= ann.y + h + pad;
  }
  if (ann.kind === "redact") {
    return (
      x >= ann.x - pad &&
      x <= ann.x + ann.width + pad &&
      y >= ann.y - pad &&
      y <= ann.y + ann.height + pad
    );
  }
  return false;
}
