// The backend canonicalizes spelling but preserves hexadecimal virtual keys.
const virtualKeys: Record<string, number> = {
  MOUSE1: 1, MOUSE2: 2, MOUSE3: 4, MOUSE4: 5, MOUSE5: 6, BACKSPACE: 8, TAB: 9, ENTER: 13,
  WHEELUP: 14, WHEELDOWN: 15, // Synthetic keys in gameinput/mnk.rs.
  SHIFT: 16, CTRL: 17, ALT: 18, CAPSLOCK: 20, ESC: 27, SPACE: 32, PAGEUP: 33, PAGEDOWN: 34,
  END: 35, HOME: 36, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, INSERT: 45, DELETE: 46,
  LSHIFT: 160, RSHIFT: 161, LCTRL: 162, RCTRL: 163, LALT: 164, RALT: 165,
}

export function bindingKeyId(token: string): number | string {
  const key = token.toUpperCase()
  if (/^F([1-9]|1[0-2])$/.test(key)) return 111 + Number(key.slice(1))
  if (/^NUM\d$/.test(key)) return 96 + Number(key.slice(3))
  if (key.length === 1) return key.charCodeAt(0)
  return /^0X[0-9A-F]{1,2}$/.test(key) ? Number(key) : virtualKeys[key] ?? key
}
