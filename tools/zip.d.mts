/** Yield entries whose names pass the filter from a ZIP or ZIP64 buffer. */
export function readZip(buffer: Buffer, want: (name: string) => boolean): Generator<{ name: string; data: Buffer }>;
