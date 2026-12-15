import { getToken } from "next-auth/jwt";

// NextAuth names the session cookie by the request protocol: "__Secure-" prefix on HTTPS
// (Render), plain on http://localhost. Pick the variant the browser actually sent, so live
// auctions work both in production behind HTTPS and with `npm start` on localhost.
function usesSecureCookies(cookieHeader) {
  if (cookieHeader.includes("__Secure-authjs.session-token")) return true;
  if (/(^|;\s*)authjs\.session-token/.test(cookieHeader)) return false;

  const baseUrl =
    process.env.AUTH_URL ??
    process.env.NEXTAUTH_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.RENDER_EXTERNAL_URL ??
    "";

  return process.env.NODE_ENV === "production" || baseUrl.startsWith("https://");
}

export function createSocketAuthMiddleware() {
  return async (socket, nextAuthDone) => {
    try {
      const cookie = socket.handshake.headers?.cookie ?? "";
      const token = await getToken({
        req: {
          headers: {
            cookie,
          },
        },
        secret: process.env.AUTH_SECRET,
        secureCookie: usesSecureCookies(cookie),
      });

      if (!token?.sub) {
        return nextAuthDone(new Error("Unauthorized"));
      }

      const role = token.role === "admin" ? "admin" : "manager";
      socket.data.user = {
        id: String(token.sub),
        role,
        name: String(token.name ?? "Unknown"),
      };

      return nextAuthDone();
    } catch (error) {
      console.error("Socket auth failed:", error);
      return nextAuthDone(new Error("Unauthorized"));
    }
  };
}
