// Test helpers: unsigned JWT-shaped tokens (the Edge runtime verifies signatures before a handler
// runs, so handlers only read the claims) and JSON requests.
export const b64url = (o: unknown) =>
  btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const token = (claims: Record<string, unknown>) =>
  `${b64url({ alg: 'HS256' })}.${b64url(claims)}.sig`;

export function post(
  url: string,
  body: unknown,
  claims: Record<string, unknown> | null,
  headers: Record<string, string> = {},
): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(claims ? { authorization: `Bearer ${token(claims)}` } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}
