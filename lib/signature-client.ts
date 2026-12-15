/** Convert either a drawn canvas signature or a white-background scan into transparent black ink. */
export async function extractSignatureImage(source: Blob | string) {
  const input = typeof source === "string" ? await (await fetch(source)).blob() : source;
  const bitmap = await createImageBitmap(input);
  const factor = Math.min(1, 2000 / bitmap.width, 1600 / bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * factor)); const height = Math.max(1, Math.round(bitmap.height * factor));
  const sourceCanvas = document.createElement("canvas"); sourceCanvas.width = width; sourceCanvas.height = height;
  const context = sourceCanvas.getContext("2d", { willReadFrequently: true });
  if (!context) { bitmap.close(); throw new Error("Signature extraction is unavailable in this browser."); }
  context.drawImage(bitmap, 0, 0, width, height); bitmap.close();
  const pixels = context.getImageData(0, 0, width, height);
  const histogram = new Uint32Array(256);
  let transparentPixels = 0;
  for (let index = 0; index < pixels.data.length; index += 4) {
    const alpha = pixels.data[index + 3];
    if (alpha < 250) transparentPixels += 1;
    if (alpha < 8) continue;
    const luminance = Math.round(pixels.data[index] * 0.299 + pixels.data[index + 1] * 0.587 + pixels.data[index + 2] * 0.114);
    histogram[luminance] += 1;
  }
  let background = 255;
  let accumulated = 0;
  const percentileTarget = Math.floor((width * height - transparentPixels) * 0.95);
  for (let value = 0; value < histogram.length; value += 1) {
    accumulated += histogram[value];
    if (accumulated >= percentileTarget) { background = value; break; }
  }
  let minX = width; let minY = height; let maxX = -1; let maxY = -1;
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const at = (y * width + x) * 4; const alpha = pixels.data[at + 3];
    const luminance = Math.round(pixels.data[at] * 0.299 + pixels.data[at + 1] * 0.587 + pixels.data[at + 2] * 0.114);
    // Ignore low-contrast paper texture in uploaded scans, then map the
    // remaining strokes to clean near-black ink on a transparent background.
    const inkStrength = transparentPixels > 0
      ? Math.max(0, Math.min(1, (225 - luminance) / 120))
      : Math.max(0, Math.min(1, (background - luminance - 44) / 52));
    // Match the server extractor: suppress faint scan noise and keep signature
    // strokes dense black while retaining antialiased edges.
    // Match the server extractor so browser-generated PDFs and ID cards retain
    // the same rich black strokes as server-generated documents.
    const polishedInk = Math.pow(inkStrength, 0.56);
    const opacity = alpha < 8 ? 0 : Math.round(alpha * polishedInk);
    pixels.data[at] = 0; pixels.data[at + 1] = 0; pixels.data[at + 2] = 0; pixels.data[at + 3] = opacity;
    if (opacity > 20) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  }
  if (maxX < minX || maxY < minY) throw new Error("No visible signature ink was found in this image.");
  const padding = Math.max(8, Math.round((maxY - minY + 1) * 0.08));
  const left = Math.max(0, minX - padding); const top = Math.max(0, minY - padding);
  const cropWidth = Math.min(width - left, maxX - minX + 1 + padding * 2); const cropHeight = Math.min(height - top, maxY - minY + 1 + padding * 2);
  const output = document.createElement("canvas"); output.width = cropWidth; output.height = cropHeight;
  const outputContext = output.getContext("2d");
  if (!outputContext) throw new Error("Could not prepare the extracted signature.");
  const cropped = outputContext.createImageData(cropWidth, cropHeight);
  for (let row = 0; row < cropHeight; row += 1) {
    const from = ((top + row) * width + left) * 4; const to = row * cropWidth * 4;
    cropped.data.set(pixels.data.subarray(from, from + cropWidth * 4), to);
  }
  outputContext.putImageData(cropped, 0, 0);
  const png = await new Promise<Blob>((resolve, reject) => output.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not export the extracted signature.")), "image/png"));
  return png;
}
