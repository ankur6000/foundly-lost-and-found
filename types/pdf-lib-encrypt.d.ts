declare module "pdf-lib-encrypt" {
  export function configure(pdfLib: unknown): void;
  export function lock(pdfBytes: Uint8Array, password: string): Promise<Uint8Array>;
}
