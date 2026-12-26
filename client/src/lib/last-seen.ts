/**
 * The figures a person last saw, for as long as the tab is open, so a number can move from there when
 * it has really changed and stay still when it has not. Keys name the person as well as the figure.
 */
const seen = new Map<string, number>();

export const lastSeen = (key?: string) => (key ? seen.get(key) : undefined);

export function rememberSeen(key: string | undefined, value: number) {
  if (key) seen.set(key, value);
}
