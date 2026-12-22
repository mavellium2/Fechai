const CANDIDATES = ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"];

export async function chromiumExecutablePath(): Promise<string> {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const { access } = await import("node:fs/promises");
  for (const path of CANDIDATES) {
    try { await access(path); return path; } catch { /* próximo */ }
  }
  throw new Error("Chromium não encontrado. Defina CHROMIUM_PATH.");
}
