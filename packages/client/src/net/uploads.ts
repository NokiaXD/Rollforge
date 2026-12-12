export interface UploadResult {
  url: string;
  kind?: "image" | "audio";
  size?: number;
}

export interface AssetInfo {
  filename: string;
  url: string;
  kind: "image" | "audio";
  size: number;
  mtimeMs: number;
}

async function uploadRaw(file: File): Promise<UploadResult> {
  const res = await fetch("/api/uploads", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      "X-File-Name": file.name,
    },
    body: file,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `upload failed: ${res.status}`);
  }
  return (await res.json()) as UploadResult;
}

export async function uploadImage(file: File): Promise<UploadResult> {
  return uploadRaw(file);
}

export async function uploadAudio(file: File): Promise<UploadResult> {
  return uploadRaw(file);
}

export async function uploadDataUrl(data: string, name = "image.png"): Promise<UploadResult> {
  const res = await fetch("/api/uploads", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data, name }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `upload failed: ${res.status}`);
  }
  return (await res.json()) as UploadResult;
}

export async function listAssets(): Promise<AssetInfo[]> {
  const res = await fetch("/api/assets", { credentials: "include" });
  if (!res.ok) throw new Error(`assets list failed: ${res.status}`);
  const data = (await res.json()) as { assets?: AssetInfo[] };
  return Array.isArray(data.assets) ? data.assets : [];
}

export async function deleteAsset(filename: string): Promise<void> {
  const res = await fetch(`/api/assets/${encodeURIComponent(filename)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `delete failed: ${res.status}`);
  }
}
