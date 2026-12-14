import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "黑皮羽球",
    short_name: "黑皮羽球",
    description: "羽球團報名與排點",
    start_url: "/",
    display: "standalone",
    background_color: "#FFF6EA",
    theme_color: "#FFF6EA",
    lang: "zh-Hant",
    // 品牌 icon 等黑柴照片提供後再畫，先用暫時的圖示
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
