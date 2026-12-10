import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { BASE_PATH } from "@/lib/base-path";

const handler = toNextJsHandler(auth);

/** Better Auth routes live at /api/auth; drop the public sub-path prefix if the request still carries it. */
function withoutBasePath(req: Request): Request {
  if (!BASE_PATH) return req;
  const url = new URL(req.url);
  if (!url.pathname.startsWith(`${BASE_PATH}/`)) return req;
  url.pathname = url.pathname.slice(BASE_PATH.length);
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(url, {
    method: req.method,
    headers: req.headers,
    body: hasBody ? req.body : undefined,
    ...(hasBody ? { duplex: "half" } : {}),
  } as RequestInit);
}

export const GET = (req: Request) => handler.GET(withoutBasePath(req));
export const POST = (req: Request) => handler.POST(withoutBasePath(req));
