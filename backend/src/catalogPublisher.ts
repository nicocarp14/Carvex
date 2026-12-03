import type { PrismaClient } from "@prisma/client";
import { buildCatalog, renderFallbackFile, CATALOG_FILE_PATH } from "./catalog.js";
import { commitFiles, getRepoFileText, isGitHubConfigured } from "./github.js";

// Publicación automática del catálogo estático a GitHub.
//
// Cuando el admin guarda un producto/categoría, se programa un commit ~20 s
// después. Varios cambios seguidos se agrupan en una sola publicación.

export const AUTO_PUBLISH_DELAY_MS = 20_000;

export type PublishResult = {
  changed: boolean;
  commitSha?: string;
  commitUrl?: string;
};

export type PublishStatus = {
  configured: boolean;
  pending: boolean;
  last: {
    at: string;
    ok: boolean;
    changed: boolean;
    commitUrl?: string;
    error?: string;
  } | null;
};

let pending = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> | null = null;
let last: PublishStatus["last"] = null;

export function scheduleCatalogPublish(
  prisma: PrismaClient,
  delayMs = AUTO_PUBLISH_DELAY_MS,
) {
  pending = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void runScheduledPublish(prisma);
  }, delayMs);
  // No mantener vivo el proceso solo por este timer.
  timer.unref?.();
}

async function runScheduledPublish(prisma: PrismaClient) {
  if (running) {
    pending = true;
    return running;
  }

  running = (async () => {
    do {
      pending = false;
      try {
        const result = await publishCatalogNow(prisma);
        last = {
          at: new Date().toISOString(),
          ok: true,
          changed: result.changed,
          commitUrl: result.commitUrl,
        };
        console.log(
          `[catalog] Publicación automática OK (${result.changed ? "commit nuevo" : "sin cambios"})`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : "Error al publicar el catálogo";
        console.error("[catalog] Falló la publicación automática:", message);
        last = { at: new Date().toISOString(), ok: false, changed: false, error: message };
      }
    } while (pending);
  })();

  try {
    await running;
  } finally {
    running = null;
  }
}

export async function publishCatalogNow(prisma: PrismaClient): Promise<PublishResult> {
  if (!isGitHubConfigured()) {
    throw new Error(
      "Falta configurar GITHUB_TOKEN en Render (permiso Contents: Read and write).",
    );
  }

  const catalog = await buildCatalog(prisma);
  const content = renderFallbackFile(catalog);
  const current = await getRepoFileText(CATALOG_FILE_PATH);

  if (current?.text === content) {
    last = { at: new Date().toISOString(), ok: true, changed: false };
    return { changed: false };
  }

  const commit = await commitFiles(
    [{ path: CATALOG_FILE_PATH, content }],
    "Actualizar catálogo desde el admin",
  );

  last = {
    at: new Date().toISOString(),
    ok: true,
    changed: true,
    commitUrl: commit.url,
  };

  return { changed: true, commitSha: commit.sha, commitUrl: commit.url };
}

export function getPublishStatus(): PublishStatus {
  return {
    configured: isGitHubConfigured(),
    pending: pending || Boolean(timer) || Boolean(running),
    last,
  };
}
