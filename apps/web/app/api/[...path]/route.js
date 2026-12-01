const routes = {
  GET: /^(workspace|health)$/,
  POST: /^(auth\/(login|logout)|products|materials|clients|sales|expenses|movements|sales\/[\da-f-]{36}\/cancel)$/,
  PATCH: /^(products|materials|clients)\/[\da-f-]{36}$/,
};

function proxyError(message, status) {
  return Response.json({ message }, { status, headers: { 'cache-control': 'no-store' } });
}

async function proxy(request, context) {
  const { path } = await context.params;
  const route = path.join('/');
  if (!routes[request.method].test(route)) {
    return proxyError('Rota indisponível.', 404);
  }
  const site = request.headers.get('sec-fetch-site');
  if (request.method !== 'GET' && (site === 'same-site' || site === 'cross-site')) {
    return proxyError('Origem da solicitação inválida.', 403);
  }

  const upstream = process.env.API_UPSTREAM || 'http://127.0.0.1:4000';
  const headers = new Headers();
  for (const key of ['accept', 'content-type', 'cookie', 'origin', 'sec-fetch-site']) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }

  try {
    const result = await fetch(new URL('/api/' + route, upstream), {
      method: request.method,
      body: request.method === 'GET' ? undefined : await request.text(),
      headers,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
    const responseHeaders = new Headers({ 'cache-control': 'no-store' });
    const type = result.headers.get('content-type');
    if (type) responseHeaders.set('content-type', type);
    for (const cookie of result.headers.getSetCookie()) {
      responseHeaders.append('set-cookie', cookie);
    }
    return new Response(result.body, { status: result.status, headers: responseHeaders });
  } catch {
    return proxyError('A API MAGEA está temporariamente indisponível.', 502);
  }
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
