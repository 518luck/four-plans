import { imageSize } from "image-size";
import {
  initPhoton,
  PhotonImage,
  resize,
  SamplingFilter,
  fliph,
  flipv,
} from "@cf-wasm/photon/others";
import photon from "@cf-wasm/photon/photon.wasm";
import { defaultOptions } from "@jsquash/webp/meta.js";
import webpFactory, {
  type WebPModule,
} from "@jsquash/webp/codec/enc/webp_enc.js";
import webpModule from "@jsquash/webp/codec/enc/webp_enc.wasm";
import { initEmscriptenModule } from "@jsquash/webp/utils.js";

let encoder: Promise<WebPModule> | undefined;
function header(data: Uint8Array) {
  const { type, width, height, orientation } = imageSize(data);
  const format = type === "jpg" ? "jpeg" : type;
  if (
    !format ||
    !["jpeg", "png", "webp", "gif"].includes(format) ||
    !width ||
    !height
  )
    throw new Error("无法识别图片");
  let hasAlpha = format === "gif",
    hasProfile = false,
    pages = 1,
    space = "srgb";
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (format === "png") {
    hasAlpha = data[25] === 4 || data[25] === 6;
    if (data[25] === 0 || data[25] === 4) space = "b-w";
    for (let i = 8; i + 12 <= data.length;) {
      const name = String.fromCharCode(...data.subarray(i + 4, i + 8));
      if (name === "tRNS") hasAlpha = true;
      if (name === "acTL") pages = view.getUint32(i + 8);
      if (["iCCP", "eXIf", "tEXt", "zTXt", "iTXt"].includes(name))
        hasProfile = true;
      i += 12 + view.getUint32(i);
    }
  } else if (format === "jpeg") {
    for (let i = 2; data[i] === 255 && i + 4 < data.length;) {
      const marker = data[i + 1];
      if (marker === 218 || marker === 217) break;
      if (marker === 192 || marker === 193 || marker === 194) {
        if (data[i + 9] === 1) space = "b-w";
        if (data[i + 9] === 4) space = "cmyk";
      }
      if ((marker >= 225 && marker <= 239) || marker === 254) hasProfile = true;
      i += 2 + view.getUint16(i + 2);
    }
  } else if (format === "webp") {
    if (data[15] === 88) {
      hasAlpha = !!(data[20] & 16);
      hasProfile = !!(data[20] & 44);
      if (data[20] & 2) pages = 2;
    } else if (data[15] === 76) hasAlpha = !!(data[24] & 16);
  }
  return {
    format,
    width,
    height,
    orientation,
    hasProfile,
    hasAlpha,
    pages,
    depth: format === "png" && data[24] === 16 ? "ushort" : "uchar",
    space,
  };
}

// Exact EXIF permutations without a resampling pass.
function orient(image: PhotonImage, orientation: number) {
  if (orientation < 5) {
    if (orientation === 2 || orientation === 3) fliph(image);
    if (orientation === 3 || orientation === 4) flipv(image);
    return image;
  }
  const w = image.get_width(),
    h = image.get_height();
  const original = new Uint32Array(image.get_raw_pixels().buffer);
  const pixels = new Uint32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = orientation === 6 || orientation === 7 ? h - 1 - y : y;
      const dy = orientation === 7 || orientation === 8 ? w - 1 - x : x;
      pixels[dy * h + dx] = original[y * w + x];
    }
  return new PhotonImage(new Uint8Array(pixels.buffer), h, w);
}

// Only the raster primitives live here. DSH owns the normalization policy,
// candidate order, byte budget, retries, request cache and cancellation.
class Raster {
  private target?: { width?: number; height?: number };
  private rotateExif = false;
  private output?: { webp: boolean; quality: number; effort?: number };
  constructor(private readonly data: Uint8Array) {}
  metadata() {
    return header(this.data);
  }
  raw() {
    return this;
  }
  rotate() {
    this.rotateExif = true;
    return this;
  }
  toColourspace(space: string) {
    if (space !== "srgb") throw new Error("只支持 sRGB");
    return this;
  }
  resize(target: Raster["target"]) {
    this.target = target;
    return this;
  }
  clone() {
    return Object.assign(new Raster(this.data), this);
  }
  jpeg({ quality }: { quality: number }) {
    this.output = { webp: false, quality };
    return this;
  }
  webp({ quality, effort }: { quality: number; effort: number }) {
    this.output = { webp: true, quality, effort };
    return this;
  }

  async toBuffer() {
    const meta = this.metadata();
    if (!initPhoton.ready) initPhoton.sync({ module: photon });
    let image = PhotonImage.new_from_byteslice(this.data);
    try {
      if (
        image.get_width() !== meta.width ||
        image.get_height() !== meta.height
      )
        throw new Error("图片尺寸不匹配");
      if (!this.output) return;
      if (this.rotateExif && meta.orientation) {
        const next = orient(image, meta.orientation);
        if (next !== image) {
          image.free();
          image = next;
        }
      }
      const w = image.get_width(),
        h = image.get_height();
      const scale = Math.min(
        1,
        (this.target?.width ?? w) / w,
        (this.target?.height ?? h) / h,
      );
      const width = Math.max(1, Math.round(w * scale)),
        height = Math.max(1, Math.round(h * scale));
      if (scale < 1) {
        const next = resize(image, width, height, SamplingFilter.Lanczos3);
        image.free();
        image = next;
      }
      const { quality, effort } = this.output;
      if (!this.output.webp)
        return { data: image.get_bytes_jpeg(quality), info: { width, height } };
      encoder ??= initEmscriptenModule<WebPModule>(webpFactory, webpModule);
      const data = (await encoder).encode(
        image.get_raw_pixels(),
        width,
        height,
        { ...defaultOptions, quality, method: effort ?? defaultOptions.method },
      );
      if (!data) throw new Error("WebP 编码失败");
      return { data, info: { width, height } };
    } finally {
      image.free();
    }
  }
}
export function imageCodec(bytes: Uint8Array) {
  return new Raster(bytes);
}
