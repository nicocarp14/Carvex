// Cliente mínimo de la API de GitHub para publicar el catálogo y las fotos
// desde el backend de Render (sin depender de una PC).
//
// Requiere GITHUB_TOKEN con permiso "Contents: Read and write" sobre el repo.
// Opcionales: GITHUB_REPO (owner/repo) y GITHUB_BRANCH (default: main).

const API = "https://api.github.com";

export const isGitHubConfigured = () => Boolean(process.env.GITHUB_TOKEN?.trim());

const repo = () => process.env.GITHUB_REPO?.trim() || "nicocarp14/Carvex";
const branch = () => process.env.GITHUB_BRANCH?.trim() || "main";

const encodePath = (path: string) =>
  path
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");

async function gh<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) throw new Error("Falta configurar GITHUB_TOKEN en el backend");

  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "carvex-admin",
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) {
    throw new Error(`GitHub ${res.status}: ${data.message ?? "error desconocido"}`);
  }
  return data;
}

export type RepoFile = {
  sha: string;
  text: string;
};

export async function getRepoFileText(path: string): Promise<RepoFile | null> {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) throw new Error("Falta configurar GITHUB_TOKEN en el backend");

  const res = await fetch(
    `${API}/repos/${repo()}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch())}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "carvex-admin",
      },
    },
  );

  if (res.status === 404) return null;
  const data = (await res.json().catch(() => ({}))) as {
    sha?: string;
    content?: string;
    encoding?: string;
    message?: string;
  };
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${data.message ?? "error desconocido"}`);
  if (!data.content) return null;

  const text =
    data.encoding === "base64"
      ? Buffer.from(data.content, "base64").toString("utf8")
      : data.content;
  return { sha: data.sha ?? "", text };
}

export type CommitFile = {
  path: string;
  content: string | Buffer;
};

export type CommitResult = {
  sha: string;
  url: string;
  files: string[];
};

// Crea un commit atómico con uno o más archivos usando la Git Data API.
// No necesita el sha previo de cada archivo: sirve tanto para crear como
// para actualizar, y evita commits intermedios.
export async function commitFiles(
  files: CommitFile[],
  message: string,
): Promise<CommitResult> {
  if (files.length === 0) throw new Error("No hay archivos para commitear");

  const run = async (): Promise<CommitResult> => {
    const ref = await gh<{ object: { sha: string } }>(
      `/repos/${repo()}/git/ref/heads/${encodeURIComponent(branch())}`,
    );
    const headSha = ref.object.sha;
    const headCommit = await gh<{ tree: { sha: string } }>(
      `/repos/${repo()}/git/commits/${headSha}`,
    );

    const tree = [];
    for (const file of files) {
      const blob = await gh<{ sha: string }>(`/repos/${repo()}/git/blobs`, {
        method: "POST",
        body: JSON.stringify({
          content: Buffer.isBuffer(file.content)
            ? file.content.toString("base64")
            : Buffer.from(file.content, "utf8").toString("base64"),
          encoding: "base64",
        }),
      });
      tree.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
    }

    const newTree = await gh<{ sha: string }>(`/repos/${repo()}/git/trees`, {
      method: "POST",
      body: JSON.stringify({ base_tree: headCommit.tree.sha, tree }),
    });

    const newCommit = await gh<{ sha: string; html_url: string }>(
      `/repos/${repo()}/git/commits`,
      {
        method: "POST",
        body: JSON.stringify({
          message,
          tree: newTree.sha,
          parents: [headSha],
        }),
      },
    );

    await gh(`/repos/${repo()}/git/refs/heads/${encodeURIComponent(branch())}`, {
      method: "PATCH",
      body: JSON.stringify({ sha: newCommit.sha, force: false }),
    });

    return {
      sha: newCommit.sha,
      url: newCommit.html_url,
      files: files.map((file) => file.path),
    };
  };

  try {
    return await run();
  } catch (err) {
    // Otro proceso pudo mover la rama entre la lectura y el PATCH.
    // Un reintento alcanza para los casos normales.
    const messageText = err instanceof Error ? err.message : "";
    if (!/GitHub (409|422)/.test(messageText)) throw err;
    return run();
  }
}
