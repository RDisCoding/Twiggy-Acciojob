import { cookies } from "next/headers";
import { getDb } from "@/core/db/client";
import { resolveSession, SESSION_COOKIE } from "@/core/auth/auth";
import { getProfile } from "@/core/profile";

/** For server components: the signed-in user's profile, or null. */
export async function currentUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const userId = await resolveSession(db, token);
  if (!userId) return null;
  return { db, userId, profile: await getProfile(db, userId) };
}
