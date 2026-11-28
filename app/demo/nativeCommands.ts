export function invoke<T>(command: string): Promise<T> {
  return Promise.reject(new Error(`${command} is available in the desktop app.`));
}

// Desktop command events have no producer in the browser.
export async function listen() {
  return () => {};
}
