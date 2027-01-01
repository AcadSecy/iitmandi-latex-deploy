declare module 'qrcode' {
  export function create(
    segments: { data: string; mode: 'byte' }[],
    options: { errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H' }
  ): { modules: { size: number; data: ArrayLike<number> } }
}
