// The staff login cookie can only be read by the server: a script running in the page can never
// copy the login. Secure (HTTPS only) wherever the POS is opened over HTTPS; a local http address
// (localhost) still works.
export const isHttps = (h: { get(name: string): string | null }, protocol = '') =>
  (h.get('x-forwarded-proto') || protocol).split(',')[0].trim().replace(':', '') === 'https';

export const safeCookie = <T extends object>(options: T | undefined, https: boolean) =>
  ({ ...options, httpOnly: true, sameSite: 'lax' as const, secure: https });
