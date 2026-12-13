/**
 * Small, privacy-friendly QR encoder for Foundly member IDs.
 * Version 2-L is enough for the alphanumeric member code (up to 47 characters).
 * The code contains only the public member ID, never profile contact details.
 */
const VERSION = 2;
const SIZE = VERSION * 4 + 17;
const DATA_CODEWORDS = 34;
const ECC_CODEWORDS = 10;
const ALPHANUMERIC = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

function appendBits(bits: number[], value: number, length: number) {
  for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
}

function multiply(a: number, b: number) {
  let result = 0;
  for (let i = 7; i >= 0; i -= 1) {
    result = (result << 1) ^ ((result >>> 7) * 0x11d);
    result ^= ((b >>> i) & 1) * a;
  }
  return result;
}

function reedSolomonRemainder(data: number[], degree: number) {
  let generator = [1];
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    const next = Array(generator.length + 1).fill(0) as number[];
    generator.forEach((coefficient, index) => {
      next[index] ^= coefficient;
      next[index + 1] ^= multiply(coefficient, root);
    });
    generator = next;
    root = multiply(root, 2);
  }
  const remainder = Array(degree).fill(0) as number[];
  for (const byte of data) {
    const factor = byte ^ remainder.shift()!;
    remainder.push(0);
    for (let i = 0; i < degree; i += 1) remainder[i] ^= multiply(generator[i + 1], factor);
  }
  return remainder;
}

function makeCodewords(value: string) {
  const bits: number[] = [];
  appendBits(bits, 0b0010, 4); // Alphanumeric mode
  appendBits(bits, value.length, 9);
  for (let i = 0; i < value.length; i += 2) {
    const first = ALPHANUMERIC.indexOf(value[i]);
    if (i + 1 < value.length) appendBits(bits, first * 45 + ALPHANUMERIC.indexOf(value[i + 1]), 11);
    else appendBits(bits, first, 6);
  }
  const capacity = DATA_CODEWORDS * 8;
  appendBits(bits, 0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  for (let pad = 0; data.length < DATA_CODEWORDS; pad += 1) data.push(pad % 2 === 0 ? 0xec : 0x11);
  return [...data, ...reedSolomonRemainder(data, ECC_CODEWORDS)];
}

export function memberQrMatrix(memberId: string): boolean[][] {
  const value = memberId.toUpperCase();
  if (!value || value.length > 47 || [...value].some((character) => !ALPHANUMERIC.includes(character))) {
    throw new Error("The member ID cannot be encoded as a QR code.");
  }

  const modules = Array.from({ length: SIZE }, () => Array(SIZE).fill(false) as boolean[]);
  const reserved = Array.from({ length: SIZE }, () => Array(SIZE).fill(false) as boolean[]);
  const setFunction = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    modules[y][x] = dark;
    reserved[y][x] = true;
  };

  const drawFinder = (centerX: number, centerY: number) => {
    for (let dy = -1; dy <= 7; dy += 1) for (let dx = -1; dx <= 7; dx += 1) {
      const x = centerX + dx;
      const y = centerY + dy;
      const inside = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
      const distance = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      setFunction(x, y, inside && (distance === 3 || distance <= 1));
    }
  };
  drawFinder(0, 0);
  drawFinder(SIZE - 7, 0);
  drawFinder(0, SIZE - 7);

  for (let i = 8; i < SIZE - 8; i += 1) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }
  for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) {
    setFunction(18 + dx, 18 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }

  const drawFormatBits = (mask: number) => {
    const formatData = (0b01 << 3) | mask; // Error correction level L
    let remainder = formatData << 10;
    for (let bit = 14; bit >= 10; bit -= 1) if (((remainder >>> bit) & 1) !== 0) remainder ^= 0x537 << (bit - 10);
    const format = ((formatData << 10) | remainder) ^ 0x5412;
    const getBit = (index: number) => ((format >>> index) & 1) !== 0;
    for (let i = 0; i <= 5; i += 1) setFunction(8, i, getBit(i));
    setFunction(8, 7, getBit(6));
    setFunction(8, 8, getBit(7));
    setFunction(7, 8, getBit(8));
    for (let i = 9; i < 15; i += 1) setFunction(14 - i, 8, getBit(i));
    for (let i = 0; i < 8; i += 1) setFunction(SIZE - 1 - i, 8, getBit(i));
    for (let i = 8; i < 15; i += 1) setFunction(8, SIZE - 15 + i, getBit(i));
    setFunction(8, SIZE - 8, true);
  };
  drawFormatBits(0); // Reserve format locations before placing message data.

  const codewords = makeCodewords(value);
  let bitIndex = 0;
  let upward = true;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < SIZE; vertical += 1) {
      const y = upward ? SIZE - 1 - vertical : vertical;
      for (let offset = 0; offset < 2; offset += 1) {
        const x = right - offset;
        if (reserved[y][x]) continue;
        const byte = codewords[Math.floor(bitIndex / 8)] ?? 0;
        let dark = bitIndex < codewords.length * 8 && ((byte >>> (7 - (bitIndex % 8))) & 1) !== 0;
        if ((x + y) % 2 === 0) dark = !dark; // Mask pattern 0
        modules[y][x] = dark;
        bitIndex += 1;
      }
    }
    upward = !upward;
  }
  drawFormatBits(0);
  return modules;
}
