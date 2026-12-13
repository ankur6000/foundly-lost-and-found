const CODE_39: Record<string, string> = {
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw",
  "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw", "8": "wnnwnnwnn", "9": "nnwwnnwnn",
  A: "wnnnnwnnw", B: "nnwnnwnnw", C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn",
  F: "nnwnwwnnn", G: "nnnnnwwnw", H: "wnnnnwwnn", I: "nnwnnwwnn", J: "nnnnwwwnn",
  K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn", N: "nnnnwnnww", O: "wnnnwnnwn",
  P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn", S: "nnwnnnwwn", T: "nnnnwnwwn",
  U: "wwnnnnnnw", V: "nwwnnnnnw", W: "wwwnnnnnn", X: "nwnnwnnnw", Y: "wwnnwnnnn",
  Z: "nwwnwnnnn", "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn",
  "$": "nwnwnwnnn", "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn",
};

/** Return a printable Code 39 barcode as narrow-unit black/white modules. */
export function memberBarcodeModules(value: string): boolean[] {
  const payload = value.toUpperCase().replace(/[^A-Z0-9 .$/+%-]/g, "-") || "FDY";
  const encoded = `*${payload}*`;
  const modules: boolean[] = [];
  for (const [characterIndex, character] of Array.from(encoded).entries()) {
    const pattern = CODE_39[character] || CODE_39["-"];
    Array.from(pattern).forEach((width, index) => {
      const isBar = index % 2 === 0;
      const moduleWidth = width === "w" ? 3 : 1;
      for (let unit = 0; unit < moduleWidth; unit++) modules.push(isBar);
    });
    if (characterIndex < encoded.length - 1) modules.push(false);
  }
  return modules;
}
