import sharp from "sharp";

/**
 * Extract the dark handwritten marks from a signature scan. The returned PNG
 * uses black ink and a transparent background, so it reads like ink in PDFs
 * even when the source was a white-background upload.
 */
export async function extractSignatureInk(input: Buffer) {
  const metadata = await sharp(input, { limitInputPixels: 60_000_000 }).metadata();
  if (!metadata.width || !metadata.height || metadata.width * metadata.height > 60_000_000) throw new Error("SIGNATURE_INVALID");

  const { data, info } = await sharp(input)
    .rotate()
    // Handle phone photos of handwritten signatures without downscaling them to a few pixels.
    .resize({ width: 2000, height: 1600, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "white" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Estimate the paper/background color instead of treating every pixel below
  // a fixed white threshold as ink. This removes light paper shadows and keeps
  // blue or grey pen strokes visible in uploaded camera photos.
  const histogram = new Uint32Array(256);
  for (const value of data) histogram[value] += 1;
  const percentileTarget = Math.floor(data.length * 0.95);
  let background = 255;
  let accumulated = 0;
  for (let value = 0; value < histogram.length; value += 1) {
    accumulated += histogram[value];
    if (accumulated >= percentileTarget) { background = value; break; }
  }

  const rgba = Buffer.alloc(info.width * info.height * 4);
  let minX = info.width; let minY = info.height; let maxX = -1; let maxY = -1;
  for (let y = 0; y < info.height; y += 1) for (let x = 0; x < info.width; x += 1) {
    const brightness = data[y * info.width + x];
    // Suppress low-contrast scan/paper texture (the grey rectangle often seen
    // in phone photos) while keeping dark and blue-pen strokes opaque.
    // Lift the paper-noise cutoff, then compress the antialias range so visible
    // handwriting reads as clean, dense black ink in every exported document.
    const contrast = background - brightness - 44;
    const strength = Math.max(0, Math.min(1, contrast / 52));
    // Keep the alpha edge smooth, but give faint pen strokes enough density to
    // print as a deliberate near-solid black mark in small PDF signature boxes.
    const opacity = strength === 0 ? 0 : Math.round(Math.pow(strength, 0.56) * 255);
    const at = (y * info.width + x) * 4;
    rgba[at] = 0; rgba[at + 1] = 0; rgba[at + 2] = 0; rgba[at + 3] = opacity;
    if (opacity > 20) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  }
  if (maxX < minX || maxY < minY) throw new Error("SIGNATURE_EMPTY");
  const padding = Math.max(8, Math.round((maxY - minY + 1) * 0.08));
  const left = Math.max(0, minX - padding); const top = Math.max(0, minY - padding);
  const width = Math.min(info.width - left, maxX - minX + 1 + padding * 2);
  const height = Math.min(info.height - top, maxY - minY + 1 + padding * 2);
  return sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract({ left, top, width, height })
    .png()
    .toBuffer();
}
