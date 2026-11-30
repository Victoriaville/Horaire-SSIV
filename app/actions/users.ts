"use server"

import { revalidatePath, unstable_noStore as noStore } from "next/cache"
import { hashPassword, getSession } from "@/app/actions/auth"
import { sql } from "@/lib/db"
import { createAuditLog } from "./audit"

interface ParsedFirefighter {
  firstName: string
  lastName: string
  email?: string
  phone?: string
}

function parseFirefighterLine(line: string): ParsedFirefighter | null {
  const trimmed = line.trim()
  if (!trimmed) return null

  // Split by comma
  const parts = trimmed.split(",").map((p) => p.trim())

  if (parts.length === 0) return null

  // First part should be the name
  const nameParts = parts[0].split(" ").filter((p) => p.length > 0)
  if (nameParts.length < 2) return null

  const firstName = nameParts[0]
  const lastName = nameParts.slice(1).join(" ")

  // Try to find email and phone in remaining parts
  let email: string | undefined
  let phone: string | undefined

  for (let i = 1; i < parts.length; i++) {
    const part = parts[i]
    if (part.includes("@")) {
      email = part
    } else if (/[\d-()]+/.test(part)) {
      phone = part
    }
  }

  // Generate email if not provided
  if (!email) {
    const emailName = `${firstName.toLowerCase()}.${lastName.toLowerCase().replace(/\s+/g, "")}`
    email = `${emailName}@pompiers.local`
  }

  return { firstName, lastName, email, phone }
}

export async function bulkImportFirefighters(
  firefightersData: string,
  teamId: number | null,
): Promise<{ success: boolean; message: string; count?: number }> {
  try {
    const lines = firefightersData.split("\n")
    const firefighters: ParsedFirefighter[] = []

    for (const line of lines) {
      const parsed = parseFirefighterLine(line)
      if (parsed) {
        firefighters.push(parsed)
      }
    }

    if (firefighters.length === 0) {
      return {
        success: false,
        message: "Aucun pompier valide trouvé dans les données",
      }
    }

    let successCount = 0

    for (const firefighter of firefighters) {
      try {
        // Check if user already exists
        const existing = await sql`
          SELECT id FROM users WHERE email = ${firefighter.email}
        `

        if (existing.length > 0) {
          continue
        }

        // Insert user
        const result = await sql`
          INSERT INTO users (first_name, last_name, email, phone, role, is_admin, password_hash)
          VALUES (
            ${firefighter.firstName},
            ${firefighter.lastName},
            ${firefighter.email},
            ${firefighter.phone || null},
            'firefighter',
            false,
            'temp_password_hash'
          )
          RETURNING id
        `

        const userId = result[0].id

        // Add to team if specified
        if (teamId) {
          await sql`
            INSERT INTO team_members (user_id, team_id)
            VALUES (${userId}, ${teamId})
          `
        }

        successCount++
      } catch (error) {
        console.error(`Error importing firefighter ${firefighter.email}:`, error)
      }
    }

    try {
      revalidatePath("/dashboard/admin")
      revalidatePath("/dashboard/users")
    } catch (revalidateError) {
      console.log("Revalidation failed (non-critical):", revalidateError)
    }

    return {
      success: true,
      message: `Importation réussie`,
      count: successCount,
    }
  } catch (error) {
    console.error("Bulk import error:", error)
    return {
      success: false,
      message: "Erreur lors de l'importation des pompiers",
    }
  }
}

// Roles valides dans le système SSIV
const VALID_ROLES = [
  "firefighter",
  "lieutenant",
  "captain",
  "acting_captain",
  "acting_lieutenant",
  "pompier_regulier",
  "other",
]

// Regex email simple mais efficace
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Fonction pour extraire les chiffres du téléphone
function extractPhoneDigits(phone: string): string {
  return phone.replace(/\D/g, "")
}

// Fonction pour formater le téléphone en (XXX) XXX-XXXX
function formatPhoneNumber(phone: string | null): string | null {
  if (!phone || phone.trim().length === 0) {
    return null
  }
  const digits = extractPhoneDigits(phone.trim())
  if (digits.length !== 10) {
    return null // Normalement impossible car validation passe avant
  }
  return `(${digits.substring(0, 3)}) ${digits.substring(3, 6)}-${digits.substring(6)}`
}

function validateFirefighterData(data: {
  firstName: string
  lastName: string
  email: string
  phone: string | null
  role: string
}): string | null {
  if (!data.firstName || data.firstName.trim().length === 0) {
    return "Le prénom est requis"
  }
  if (data.firstName.trim().length > 100) {
    return "Le prénom ne peut pas dépasser 100 caractères"
  }
  if (!data.lastName || data.lastName.trim().length === 0) {
    return "Le nom de famille est requis"
  }
  if (data.lastName.trim().length > 100) {
    return "Le nom de famille ne peut pas dépasser 100 caractères"
  }
  if (!data.email || !EMAIL_REGEX.test(data.email.trim())) {
    return "L'adresse email est invalide"
  }
  if (data.email.trim().length > 255) {
    return "L'adresse email ne peut pas dépasser 255 caractères"
  }
  // Validation stricte du téléphone : exactement 10 chiffres
  if (data.phone && data.phone.trim().length > 0) {
    const phoneDigits = extractPhoneDigits(data.phone.trim())
    if (phoneDigits.length !== 10) {
      return "Le numéro de téléphone doit contenir exactement 10 chiffres"
    }
  }
  if (!VALID_ROLES.includes(data.role)) {
    return `Le rôle "${data.role}" n'est pas valide`
  }
  return null
}

export async function addFirefighter(data: {
  firstName: string
  lastName: string
  email: string
  phone: string | null
  role: string
  teamId: number | null
}): Promise<{ success: boolean; message: string }> {
  try {
    // SECURITY: Check that the current user is an admin
    const currentUser = await getSession()
    if (!currentUser || !currentUser.is_admin) {
      return {
        success: false,
        message: "Non autorisé. Seuls les administrateurs peuvent ajouter des pompiers.",
      }
    }

    // VALIDATION: Vérifier les données d'entrée
    const validationError = validateFirefighterData(data)
    if (validationError) {
      return { success: false, message: validationError }
    }

    // Normaliser les données
    const cleanData = {
      firstName: data.firstName.trim(),
      lastName: data.lastName.trim(),
      email: data.email.trim().toLowerCase(),
      phone: formatPhoneNumber(data.phone),
      role: data.role,
      teamId: data.teamId,
    }

    // Check if user already exists
    const existing = await sql`SELECT id FROM users WHERE email = ${cleanData.email}`

    if (existing.length > 0) {
      return {
        success: false,
        message: "Un pompier avec cet email existe déjà",
      }
    }

    const defaultPassword = "SSIV2026"
    const passwordHash = await hashPassword(defaultPassword)

    // Insert user
    const result = await sql`
      INSERT INTO users (first_name, last_name, email, phone, role, is_admin, password_hash)
      VALUES (
        ${cleanData.firstName},
        ${cleanData.lastName},
        ${cleanData.email},
        ${cleanData.phone},
        ${cleanData.role},
        false,
        ${passwordHash}
      )
      RETURNING id
    `

    const userId = result[0].id

    // Add to team if specified
    if (cleanData.teamId) {
      await sql`
        INSERT INTO team_members (user_id, team_id)
        VALUES (${userId}, ${cleanData.teamId})
        ON CONFLICT DO NOTHING
      `
    }

    // Log the action (currentUser is already verified as admin above)
    await createAuditLog({
      userId: currentUser.id,
      actionType: "USER_CREATED",
      tableName: "users",
      recordId: userId,
      description: `Pompier ajouté: ${cleanData.firstName} ${cleanData.lastName} (${cleanData.email})`,
      newValues: { firstName: cleanData.firstName, lastName: cleanData.lastName, email: cleanData.email, role: cleanData.role },
    })

    try {
      revalidatePath("/dashboard/firefighters")
      revalidatePath("/dashboard/teams")
    } catch (revalidateError) {
      console.log("Revalidation failed (non-critical):", revalidateError)
    }

    return {
      success: true,
      message: "Pompier ajouté avec succès",
    }
  } catch (error) {
    console.error("Error adding firefighter:", error)
    return {
      success: false,
      message: "Erreur lors de l'ajout du pompier",
    }
  }
}

export async function getAllFirefighters() {
  noStore()

  try {
    const firefighters = await sql`
      SELECT 
        u.id,
        u.first_name,
        u.last_name,
        u.email,
        u.role
      FROM users u
      ORDER BY u.last_name, u.first_name
    `

    return firefighters
  } catch (error) {
    console.error("Error getting firefighters:", error)
    return []
  }
}

export async function getAllUsers() {
  noStore()

  try {
    const users = await sql`
      SELECT 
        u.id,
        u.first_name,
        u.last_name,
        u.email,
        u.role
      FROM users u
      ORDER BY u.last_name, u.first_name
    `

    return users
  } catch (error) {
    console.error("Error getting all users:", error)
    return []
  }
}

export async function updateFirefighter(
  userId: number,
  data: {
    firstName: string
    lastName: string
    email: string
    phone: string | null
    role: string
    teamIds: number[]
  },
) {
  const user = await getSession()
  if (!user?.is_admin) {
    return { success: false, message: "Non autorisé" }
  }

  // VALIDATION: Vérifier les données d'entrée
  const validationError = validateFirefighterData(data)
  if (validationError) {
    return { success: false, message: validationError }
  }

  // Normaliser les données
  const cleanData = {
    firstName: data.firstName.trim(),
    lastName: data.lastName.trim(),
    email: data.email.trim().toLowerCase(),
    phone: formatPhoneNumber(data.phone),
    role: data.role,
    teamIds: data.teamIds,
  }

  try {
    const oldUser = await sql`
      SELECT first_name, last_name, email, phone, role FROM users WHERE id = ${userId}
    `

    await sql`
      UPDATE users
      SET 
        first_name = ${cleanData.firstName},
        last_name = ${cleanData.lastName},
        email = ${cleanData.email},
        phone = ${cleanData.phone},
        role = ${cleanData.role},
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ${userId}
    `

    await sql`
      DELETE FROM team_members WHERE user_id = ${userId}
    `

    for (const teamId of cleanData.teamIds) {
      await sql`
        INSERT INTO team_members (user_id, team_id)
        VALUES (${userId}, ${teamId})
        ON CONFLICT DO NOTHING
      `
    }

    await createAuditLog({
      userId: user.id,
      actionType: "USER_UPDATED",
      tableName: "users",
      recordId: userId,
      description: `Pompier modifié: ${cleanData.firstName} ${cleanData.lastName}`,
      oldValues: oldUser[0],
      newValues: {
        firstName: cleanData.firstName,
        lastName: cleanData.lastName,
        email: cleanData.email,
        phone: cleanData.phone,
        role: cleanData.role,
      },
    })

    revalidatePath("/dashboard/firefighters")
    revalidatePath("/dashboard/teams")
    return { success: true, message: "Pompier mis à jour avec succès" }
  } catch (error) {
    console.error("Error updating firefighter:", error)
    const errorMessage = error instanceof Error ? error.message : "Erreur inconnue"
    return {
      success: false,
      message: `Erreur lors de la mise à jour du pompier: ${errorMessage}`,
    }
  }
}

export async function deleteFirefighter(userId: number) {
  const user = await getSession()
  if (!user?.is_admin) {
    return { error: "Non autorisé" }
  }

  try {
    const deletedUser = await sql`
      SELECT first_name, last_name, email FROM users WHERE id = ${userId}
    `

    await sql`
      DELETE FROM users WHERE id = ${userId}
    `

    if (deletedUser.length > 0) {
      await createAuditLog({
        userId: user.id,
        actionType: "USER_DELETED",
        tableName: "users",
        recordId: userId,
        description: `Pompier supprimé: ${deletedUser[0].first_name} ${deletedUser[0].last_name} (${deletedUser[0].email})`,
        oldValues: deletedUser[0],
      })
    }

    revalidatePath("/dashboard/firefighters")
    return { success: true }
  } catch (error) {
    return { error: "Erreur lors de la suppression" }
  }
}

export async function updateFirefighterRole(userId: number, role: string) {
  const user = await getSession()
  if (!user?.is_admin) {
    return { error: "Non autorisé" }
  }

  try {
    const oldUser = await sql`
      SELECT first_name, last_name, role FROM users WHERE id = ${userId}
    `

    await sql`
      UPDATE users
      SET role = ${role}, updated_at = CURRENT_TIMESTAMP
      WHERE id = ${userId}
    `

    if (oldUser.length > 0) {
      await createAuditLog({
        userId: user.id,
        actionType: "USER_ROLE_UPDATED",
        tableName: "users",
        recordId: userId,
        description: `Rôle modifié pour ${oldUser[0].first_name} ${oldUser[0].last_name}: ${oldUser[0].role} → ${role}`,
        oldValues: { role: oldUser[0].role },
        newValues: { role },
      })
    }

    revalidatePath("/dashboard/firefighters")
    return { success: true }
  } catch (error) {
    return { error: "Erreur lors de la mise à jour du rôle" }
  }
}
