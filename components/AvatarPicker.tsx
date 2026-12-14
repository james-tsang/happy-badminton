"use client";

/* eslint-disable @next/next/no-img-element */
import { useRef, useState, useTransition } from "react";
import { removeAvatarAction, uploadAvatarAction } from "@/app/me/actions";

const SIZE = 512;

/** 置中裁成正方形、縮到 512px、轉成 JPEG；手機照片動輒好幾 MB，先在瀏覽器縮小 */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(SIZE, side);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("無法處理這張圖片"))), "image/jpeg", 0.85));
}

export default function AvatarPicker({ name, url }: { name: string | null; url: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState(url);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function onPick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const blob = await shrink(file);
      const fd = new FormData();
      fd.set("avatar", new File([blob], "avatar.jpg", { type: "image/jpeg" }));
      start(async () => {
        const res = await uploadAvatarAction(fd);
        if (res.error) setError(res.error);
        else setPreview(res.url ?? null);
      });
    } catch {
      setError("這張圖片讀不出來，換一張試試");
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="row" style={{ gap: 12 }}>
      <button type="button" className="avatar-pick" onClick={() => input.current?.click()} disabled={pending} aria-label="更換頭像">
        {preview ? <img src={preview} alt="" /> : <span>{(name ?? "?").slice(0, 1)}</span>}
        <span className="avatar-badge" aria-hidden>
          {pending ? "…" : "＋"}
        </span>
      </button>
      <div className="stack" style={{ gap: 4 }}>
        <button type="button" className="btn small secondary" onClick={() => input.current?.click()} disabled={pending}>
          {pending ? "上傳中…" : preview ? "換頭像" : "上傳頭像"}
        </button>
        {preview && !pending && (
          <button
            type="button"
            className="btn small ghost"
            onClick={() =>
              start(async () => {
                await removeAvatarAction();
                setPreview(null);
              })
            }
          >
            移除
          </button>
        )}
        {error && <span className="small" style={{ color: "var(--danger)" }}>{error}</span>}
      </div>
      {/* 手機上會跳出系統選單：照片圖庫、拍照、選擇檔案 */}
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => onPick(e.target.files?.[0])} />
    </div>
  );
}
