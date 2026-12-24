export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Bounds = { x: number; y: number; width: number; height: number };
/** `x` e `y` são o ponto do desenho que fica no meio da tela. */
export type Camera = Point & { zoom: number };

export const MAX_ZOOM = 4;
/** Quanto dá para afastar além do enquadramento. */
const OUT_LIMIT = 0.6;
/** Espaço dos botões em cima e da borda embaixo. */
const INSET = { top: 60, bottom: 20, side: 20 };

/** Mostra o desenho inteiro, no maior tamanho que cabe. */
export function fitCamera(bounds: Bounds, size: Size): Camera {
  const zoom = Math.min(1.4, (size.width - INSET.side * 2) / bounds.width, (size.height - INSET.top - INSET.bottom) / bounds.height);
  const safe = Math.max(0.05, zoom);
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 - (INSET.top - INSET.bottom) / 2 / safe, zoom: safe };
}

export function toScreen(camera: Camera, size: Size, point: Point): Point {
  return { x: (point.x - camera.x) * camera.zoom + size.width / 2, y: (point.y - camera.y) * camera.zoom + size.height / 2 };
}

export function toWorld(camera: Camera, size: Size, point: Point): Point {
  return { x: (point.x - size.width / 2) / camera.zoom + camera.x, y: (point.y - size.height / 2) / camera.zoom + camera.y };
}

/** Aproxima sem tirar do lugar o ponto que está sob o cursor ou entre os dedos. */
export function zoomAt(camera: Camera, size: Size, at: Point, factor: number, fit: Camera): Camera {
  const zoom = Math.min(MAX_ZOOM, Math.max(fit.zoom * OUT_LIMIT, camera.zoom * factor));
  const anchor = toWorld(camera, size, at);
  return { zoom, x: anchor.x - (at.x - size.width / 2) / zoom, y: anchor.y - (at.y - size.height / 2) / zoom };
}

/** O centro da tela nunca sai do desenho: arrastar demais não deixa a pessoa no vazio. */
export function clampCamera(camera: Camera, bounds: Bounds): Camera {
  return {
    zoom: camera.zoom,
    x: Math.min(bounds.x + bounds.width, Math.max(bounds.x, camera.x)),
    y: Math.min(bounds.y + bounds.height, Math.max(bounds.y, camera.y)),
  };
}
