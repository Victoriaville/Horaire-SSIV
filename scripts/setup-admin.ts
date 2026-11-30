import { sql } from "@/lib/db"
import { hashPassword } from "@/app/actions/auth"

function assertTestDatabase(databaseUrl: string | undefined) {
  let url: URL
  try {
    url = new URL(databaseUrl || "")
  } catch {
    throw new Error("DATABASE_URL invalide : configuration administrateur annulée")
  }

  const allowedHosts = new Set([
    "ep-divine-rice-adqogqu8.c-2.us-east-1.aws.neon.tech",
    "ep-divine-rice-adqogqu8-pooler.c-2.us-east-1.aws.neon.tech",
  ])
  const allowedParameters = new Set(["sslmode", "channel_binding"])

  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !allowedHosts.has(url.hostname) ||
    url.pathname !== "/neondb" ||
    (url.port && url.port !== "5432") ||
    [...url.searchParams.keys()].some((key) => !allowedParameters.has(key))
  ) {
    throw new Error("Base autre que Neon test ou paramètres non autorisés : configuration administrateur annulée")
  }
}

async function setupAdmin() {
  assertTestDatabase(process.env.DATABASE_URL)
  console.log("[v0] Setting up admin user...")

  const email = "admin@caserne.ca"
  const password = "admin123"
  const passwordHash = await hashPassword(password)

  // Check if admin exists
  const existing = await sql`
    SELECT id FROM users WHERE email = ${email}
  `

  if (existing.length > 0) {
    // Update existing admin
    await sql`
      UPDATE users 
      SET password_hash = ${passwordHash}
      WHERE email = ${email}
    `
    console.log("[v0] Admin user updated successfully")
  } else {
    // Create new admin
    await sql`
      INSERT INTO users (email, password_hash, first_name, last_name, role, is_admin)
      VALUES (${email}, ${passwordHash}, 'Admin', 'Système', 'captain', TRUE)
    `
    console.log("[v0] Admin user created successfully")
  }

  console.log("[v0] Admin credentials:")
  console.log("[v0] Email:", email)
  console.log("[v0] Password:", password)
  console.log("[v0] You can now log in with these credentials")
}

setupAdmin().catch((error) => {
  console.error("[v0] Error setting up admin:", error)
  process.exit(1)
})
