// Says that an older version was restored, so that the PDF is made again. A
// restored file is a new one: wait until it is open, because the compile takes
// the main file from the open file.
export async function announceRestore(opening?: Promise<unknown>) {
  try {
    await opening
  } catch {
    // the editor says why the file does not open
  }
  window.dispatchEvent(new CustomEvent('history:restored'))
}
