import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { authConfig } from "@/auth.config";
import { getDb } from "@/lib/mongodb";
import { toObjectId } from "@/lib/db/object-id";
import { getClientIp, getSharedLimiter } from "@/lib/rate-limit.mjs";
import { loginSchema } from "@/lib/validations";

class RateLimited extends CredentialsSignin {
  code = "rate_limited";
}

// 10 attempts per 15 minutes per email+IP; a successful login clears the counter.
const loginLimiter = getSharedLimiter("login", { limit: 10, windowMs: 15 * 60 * 1000 });

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse(credentials);

        if (!parsed.success) return null;

        const normalizedEmail = parsed.data.email.trim().toLowerCase();

        // When the IP cannot be determined, key by email only.
        const ip = getClientIp(request?.headers);
        const limiterKey = ip === "unknown" ? normalizedEmail : `${ip}|${normalizedEmail}`;
        if (!loginLimiter.check(limiterKey).ok) throw new RateLimited();

        const db = await getDb();
        const users = db.collection("users");

        const user = await users.findOne({ email: normalizedEmail });
        if (!user) return null;

        const isPasswordValid = await bcrypt.compare(
          parsed.data.password,
          user.passwordHash
        );

        if (!isPasswordValid) return null;

        loginLimiter.reset(limiterKey);

        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async jwt({ token, user }) {
      if (user) {
        const incomingRole = (user as { role?: unknown }).role;
        token.role = incomingRole === "admin" || incomingRole === "manager"
          ? incomingRole
          : "manager";
        return token;
      }

      if (token.sub) {
        const db = await getDb();
        const users = db.collection("users");
        const userObjectId = toObjectId(token.sub);

        if (userObjectId) {
          const persistedUser = await users.findOne(
            { _id: userObjectId },
            { projection: { role: 1 } }
          );

          // Deleted users must not keep a valid session; returning null clears it.
          if (!persistedUser) return null;

          token.role = persistedUser.role === "admin" ? "admin" : "manager";
        }
      }

      return token;
    },
  },
});
