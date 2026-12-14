/* eslint-disable @next/next/no-img-element */
export default function Avatar({ name, url, size = 40 }: { name: string | null | undefined; url?: string | null; size?: number }) {
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (url) return <img className="avatar" src={url} alt="" style={style} />;
  return (
    <span className="avatar" style={style} aria-hidden>
      {(name ?? "?").slice(0, 1)}
    </span>
  );
}
