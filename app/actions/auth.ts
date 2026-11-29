"use server"

import { cookies, headers } from "next/headers"
import { sql } from "@/lib/db"
import { redirect } from "next/navigation"
import { createJWT, decodeJWT } from "@/lib/jwt"
import { encryptToken, decryptToken } from "@/lib/jwe"
import { isRateLimited, recordFailedAttempt, resetRateLimit, getClientIP } from "@/lib/rate-limit"
import { hashPassword as hashPasswordArgon2, verifyPassword as verifyPasswordArgon2, verifyPBKDF2 } from "@/lib/password-crypto"
import { createAuditLog } from "@/app/actions/audit"

export interface User {
  id: number
  email: string
  first_name: string
  last_name: string
  role: "captain" | "lieutenant" | "firefighter"
  is_admin: boolean
  is_owner?: boolean // Added optional is_owner field for owner permissions
  phone?: string
  password_force_reset?: boolean // Flag to force password reset on next login
}

function generateUUID(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === "x" ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export async function hashPassword(password: string): Promise<string> {
  // Use Argon2id for new passwords (more secure than PBKDF2)
  return await hashPasswordArgon2(password)
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    // Detect format: Argon2id starts with $argon2id$, PBKDF2 is base64
    if (hash.startsWith("$argon2id$")) {
      // Modern Argon2id hash
      return await verifyPasswordArgon2(password, hash)
    } else {
      // Legacy PBKDF2 hash (base64 format)
      return await verifyPBKDF2(password, hash)
    }
  } catch (error) {
    console.error("[v0] Error verifying password:", error)
    return false
  }
}

async function createSession(userId: number): Promise<string> {
  const sessionToken = generateUUID()
  const cookieStore = await cookies()

  // Detect HTTPS from the APP URL
  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  const isHttps = appUrl?.startsWith("https://") ?? true

  // Build cookie options - DO NOT set domain explicitly as this breaks cookie persistence on Vercel
  // Let Next.js handle cookie domain automatically based on the request
  // Important: When secure=true (HTTPS), use sameSite="none" to ensure cookies persist across navigation
  // in v0 perso and other multi-domain environments
  const cookieOptions: any = {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? "none" : "lax",
    maxAge: 60 * 60 * 24 * 7, // 7 days
    path: "/",
  }

  // Create JWT using jose (edge-runtime compatible)
  const jwt = await createJWT(userId.toString())

  // SECURE: Encrypt the JWT before storing in cookie
  // This ensures the JWT is completely opaque and cannot be read without the encryption key
  const encryptedJwt = await encryptToken(jwt)

  cookieStore.set("session", sessionToken, cookieOptions)
  cookieStore.set("userId", encryptedJwt, cookieOptions)

  return sessionToken
}

const sessionCache = new Map<string, { user: User | null; timestamp: number }>()
const CACHE_TTL = 60000 // 60 seconds (increased from 5 seconds)

export async function getSession(): Promise<User | null> {
  try {
    const cookieStore = await cookies()
    const encryptedJwtToken = cookieStore.get("userId")?.value

    if (!encryptedJwtToken) {
      return null
    }

    // SECURE: Decrypt the JWT first, then decode
    const jwtToken = await decryptToken(encryptedJwtToken)
    if (!jwtToken) {
      return null
    }

    // Decode and verify the JWT
    const decoded = await decodeJWT(jwtToken)
    if (!decoded || !decoded.id) {
      return null
    }

    const userId = Number.parseInt(decoded.id)

    // Check cache first
    const cacheKey = `user_${userId}`
    const cached = sessionCache.get(cacheKey)
    const now = Date.now()

    if (cached && now - cached.timestamp < CACHE_TTL) {
      return cached.user
    }

    let retries = 3
    let delay = 100 // Start with 100ms delay

    while (retries > 0) {
      try {
        // Cache miss or expired, fetch from database
        const result = await sql`
          SELECT id, email, first_name, last_name, role, is_admin, is_owner, phone, password_force_reset
          FROM users
          WHERE id = ${userId}
        `

        const user = result.length > 0 ? (result[0] as User) : null

        // Update cache
        sessionCache.set(cacheKey, { user, timestamp: now })

        // Clean up old cache entries (keep cache size manageable)
        if (sessionCache.size > 100) {
          const entries = Array.from(sessionCache.entries())
          entries.sort((a, b) => a[1].timestamp - b[1].timestamp)
          // Remove oldest 20 entries
          for (let i = 0; i < 20; i++) {
            sessionCache.delete(entries[i][0])
          }
        }

        return user
      } catch (dbError) {
        const errorMessage = dbError instanceof Error ? dbError.message : String(dbError)

        if (errorMessage.includes("Too Many") || errorMessage.includes("rate limit") || errorMessage.includes("429")) {
          retries--

          if (retries > 0) {
            // Wait before retrying
            await new Promise((resolve) => setTimeout(resolve, delay))
            delay *= 2 // Exponential backoff
            continue
          } else {
            if (cached) {
              return cached.user
            }
          }
        }

        throw dbError
      }
    }

    return null
  } catch (error) {
    return null
  }
}

async function destroySession(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete("session")
  cookieStore.delete("userId")
}

export async function login(formData: FormData) {
  const email = formData.get("email") as string
  const password = formData.get("password") as string

  const headersInstance = await headers()
  const ip = getClientIP(headersInstance)

  // Check if IP is rate limited
  const rateLimitCheck = isRateLimited(ip)
  if (rateLimitCheck.isLocked) {
    return { error: "Compte temporairement verrouillé. Veuillez réessayer dans 15 minutes." }
  }

  if (process.env.VERCEL_ENV === "preview" && email === "v0-diagnostic@example.invalid") {
    recordFailedAttempt(ip)

    if (process.env.VERCEL_GIT_COMMIT_REF !== "test") {
      return { error: "Diagnostic Preview : branche test non confirmée ; aucune requête exécutée." }
    }

    try {
      const connectionString = process.env.DATABASE_URL
      const connection = connectionString ? new URL(connectionString) : null
      const expectedHosts = [
        "ep-divine-rice-adqogqu8.c-2.us-east-1.aws.neon.tech",
        "ep-divine-rice-adqogqu8-pooler.c-2.us-east-1.aws.neon.tech",
      ]

      if (!connection || !expectedHosts.includes(connection.hostname) || connection.pathname !== "/neondb") {
        return { error: "Diagnostic Preview : cible inattendue ou absente ; aucune requête exécutée." }
      }

      await sql`SELECT 1 WHERE ${crypto.randomUUID()}::text IS NOT NULL`
      return { error: "Diagnostic Preview : cible attendue et lecture réussie." }
    } catch {
      return { error: "Diagnostic Preview : lecture impossible." }
    }
  }

  let shouldRedirectToPassword = false
  let userId: number | null = null

  try {
    const result = await sql`
      SELECT id, email, password_hash, first_name, last_name, role, is_admin, is_owner, password_force_reset
      FROM users
      WHERE email = ${email}
    `

    // Check if user exists
    if (result.length === 0) {
      recordFailedAttempt(ip)
      return { error: "Identifiants invalides" }
    }

    const user = result[0]

    // Check if password is required
    if (user.password_hash !== null && user.password_hash !== undefined) {
      // If user has a password set, verify it
      if (!password) {
        recordFailedAttempt(ip)
        return { error: "Identifiants invalides" }
      }
      const isValid = await verifyPassword(password, user.password_hash)
      if (!isValid) {
        recordFailedAttempt(ip)
        return { error: "Identifiants invalides" }
      }

      // Check if password needs to be reset (security upgrade or admin reset)
      if (user.password_force_reset) {
        // Password is valid, but user must change it
        // Create a real session for authentication
        resetRateLimit(ip)
        await createSession(user.id)
        
        // Log the login event
        await createAuditLog({
          userId: user.id,
          actionType: "LOGIN",
          tableName: "users",
          recordId: user.id,
          description: `User ${user.email} logged in (password reset required)`,
        })
        
        // Set flag to redirect AFTER exiting the try/catch
        // Don't return here - let function continue to redirect logic
        shouldRedirectToPassword = true
        userId = user.id
      } else {
        // Only create session if NOT a forced reset (already created above)
        // Successful login - reset rate limit
        resetRateLimit(ip)
        await createSession(user.id)
        
        // Log the login event
        await createAuditLog({
          userId: user.id,
          actionType: "LOGIN",
          tableName: "users",
          recordId: user.id,
          description: `L'utilisateur ${user.email} s'est connecté avec succès`,
        })
      }
    }
  } catch (error) {
    // Record failed attempt on error
    recordFailedAttempt(ip)

    if (error instanceof Error && error.message.includes("Too Many Requests")) {
      return { error: "Identifiants invalides" }
    }

    return { error: "Identifiants invalides" }
  }

  // Check if we need to redirect to password page OUTSIDE the try/catch
  if (shouldRedirectToPassword) {
    redirect("/dashboard/settings/password?reason=admin_reset")
  }

  // Redirect after successful login - OUTSIDE try/catch so redirect exception is not caught
  redirect("/dashboard")
}

export async function logout() {
  try {
    // Get the current session before destroying it
    const session = await getSession()
    
    if (session) {
      // Log the logout event BEFORE destroying the session
      await createAuditLog({
        userId: session.id,
        actionType: "LOGOUT",
        tableName: "users",
        recordId: session.id,
        description: `L'utilisateur ${session.email} s'est déconnecté`,
      })
    }
  } catch (error) {
    console.error("[v0] Error logging logout event:", error)
  }
  
  // Destroy session after logging
  await destroySession()
  redirect("/login")
}
