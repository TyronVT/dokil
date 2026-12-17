/** The payment code is for the scanner inside Send. Someone who scans it with the phone's own camera lands there too. */
export const redirectSystemPath = ({ path }: { path: string; initial: boolean }) =>
  /^dokil:\/\/pay\//i.test(path) ? '/send/touch' : path;
