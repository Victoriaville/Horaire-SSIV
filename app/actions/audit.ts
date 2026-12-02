"use server"

import { neon } from "@neondatabase/serverless"
import { headers } from "next/headers"

const sql = neon(process.env.DATABASE_URL!)

export type AuditActionType =
  | "ASSIGNMENT_CREATED"
  | "ASSIGNMENT_DELETED"
  | "SECOND_REPLACEMENT_ADDED"
  | "REPLACEMENT_CREATED"
  | "REPLACEMENT_APPROVED"
  | "REPLACEMENT_REJECTED"
  | "REPLACEMENT_REQUEST_APPROVED"
  | "REPLACEMENT_REQUEST_REJECTED"
  | "REPLACEMENT_ASSIGNED"
  | "REPLACEMENT_APPLICATION_ADDED"
  | "EXCHANGE_CREATED"
  | "EXCHANGE_APPROVED"
  | "EXCHANGE_REJECTED"
  | "EXCHANGE_CANCELLED"
  | "EXCHANGE_APPROVED_CANCELLED"
  | "LEAVE_CREATED"
  | "LEAVE_APPROVED"
  | "LEAVE_REJECTED"
  | "LEAVE_UPDATED"
  | "LEAVE_DELETED"
  | "NOTIFICATION_ERROR_ACKNOWLEDGED"
  | "ADMIN_STATUS_CHANGED"
  | "OWNER_STATUS_CHANGED"
  | "LOGIN"
  | "LOGOUT"
  | "PASSWORD_CHANGED_OWN"
  | "PASSWORD_RESET_ADMIN"
  | "SHIFT_CREATED"
  | "SHIFT_DELETED"
  | "SHIFT_UPDATED"
  | "TEAM_CREATED"
  | "TEAM_MEMBER_ADDED"
  | "TEAM_MEMBER_REMOVED"
  | "FIREFIGHTER_ROLE_UPDATED"
  | "FIREFIGHTER_DELETED"
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_DELETED"
  | "USER_ROLE_UPDATED"
  | "TEAM_MEMBERS_REORDERED"
  | "SHIFT_ASSIGNMENT_CREATED"
  | "SHIFT_ASSIGNMENT_DELETED"
  | "SHIFT_NOTE_CREATED"
  | "SHIFT_NOTE_UPDATED"
  | "NOTIFICATION_SENT_MANUAL"

interface AuditLogParams {
  userId: number
  actionType: AuditActionType
  tableName?: string
  recordId?: number
  oldValues?: Record<string, any> | null
  newValues?: Record<string, any> | null
  description: string
}

/**
 * Fonction principale pour créer un log d'audit
 * Utilisée partout dans l'application pour tracer les actions importantes
 */
export async function createAuditLog(params: AuditLogParams): Promise<void> {
  try {
    const headersList = await headers()
    const ipAddress = headersList.get("x-forwarded-for") || headersList.get("x-real-ip") || null

    await sql`
      INSERT INTO audit_logs (
        user_id,
        action_type,
        table_name,
        record_id,
        old_values,
        new_values,
        description,
        ip_address
      ) VALUES (
        ${params.userId},
        ${params.actionType},
        ${params.tableName || null},
        ${params.recordId || null},
        ${params.oldValues ? JSON.stringify(params.oldValues) : null},
        ${params.newValues ? JSON.stringify(params.newValues) : null},
        ${params.description},
        ${ipAddress}
      )
    `
  } catch (error) {
    console.error("[v0] Error creating audit log:", error)
    // Ne pas faire échouer l'opération principale si le logging échoue
  }
}

/**
 * Récupérer les logs d'audit avec pagination et filtres
 */
export async function getAuditLogs(options: {
  page?: number
  limit?: number
  userIds?: number[]
  actionTypes?: AuditActionType[]
  startDate?: string
  endDate?: string
}) {
  const page = options.page || 1
  const limit = options.limit || 100
  const offset = (page - 1) * limit

  try {
    let whereClause = sql``
    const conditions: any[] = []

    // Construire les conditions de filtre
    if (options.userIds && options.userIds.length > 0) {
      if (options.userIds.length === 1) {
        conditions.push(sql`user_id = ${options.userIds[0]}`)
      } else {
        // Pour plusieurs userIds, utiliser OR
        const orParts = options.userIds.map(id => sql`user_id = ${id}`)
        conditions.push(orParts.length > 0 ? orParts[0] : sql`1=0`)
        for (let i = 1; i < orParts.length; i++) {
          conditions[conditions.length - 1] = sql`${conditions[conditions.length - 1]} OR ${orParts[i]}`
        }
        // Encapsuler dans des parenthèses
        if (orParts.length > 1) {
          conditions[conditions.length - 1] = sql`(${conditions[conditions.length - 1]})`
        }
      }
    }

    if (options.actionTypes && options.actionTypes.length > 0) {
      if (options.actionTypes.length === 1) {
        conditions.push(sql`action_type = ${options.actionTypes[0]}`)
      } else {
        // Pour plusieurs actionTypes, utiliser OR
        const orParts = options.actionTypes.map(type => sql`action_type = ${type}`)
        conditions.push(orParts.length > 0 ? orParts[0] : sql`1=0`)
        for (let i = 1; i < orParts.length; i++) {
          conditions[conditions.length - 1] = sql`${conditions[conditions.length - 1]} OR ${orParts[i]}`
        }
        // Encapsuler dans des parenthèses
        if (orParts.length > 1) {
          conditions[conditions.length - 1] = sql`(${conditions[conditions.length - 1]})`
        }
      }
    }

    if (options.startDate) {
      conditions.push(sql`created_at >= ${options.startDate}`)
    }

    if (options.endDate) {
      conditions.push(sql`created_at <= ${options.endDate}`)
    }

    // Construire la clause WHERE
    if (conditions.length > 0) {
      whereClause = sql`WHERE ${conditions[0]}`
      for (let i = 1; i < conditions.length; i++) {
        whereClause = sql`${whereClause} AND ${conditions[i]}`
      }
    }

    // Compter le total
    const countResult = await sql`
      SELECT COUNT(*) as total
      FROM audit_logs
      ${whereClause}
    `

    const total = Number.parseInt(countResult[0]?.total || "0")

    // Récupérer les logs avec les informations de l'utilisateur
    const logs = await sql`
      SELECT 
        al.id,
        al.user_id,
        al.action_type,
        al.table_name,
        al.record_id,
        al.old_values,
        al.new_values,
        al.description,
        al.ip_address,
        al.created_at,
        u.first_name,
        u.last_name,
        u.email
      FROM audit_logs al
      LEFT JOIN users u ON al.user_id = u.id
      ${whereClause}
      ORDER BY al.created_at DESC
      LIMIT ${limit}
      OFFSET ${offset}
    `

    return {
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    }
  } catch (error) {
    console.error("[v0] Error fetching audit logs:", error)
    throw new Error("Erreur lors de la récupération des logs d'audit")
  }
}

/**
 * Nettoyer les logs de plus d'1 an
 * Cette fonction peut être appelée par un cron job
 */
export async function cleanupOldAuditLogs(): Promise<number> {
  try {
    const result = await sql`
      DELETE FROM audit_logs
      WHERE created_at < CURRENT_TIMESTAMP - INTERVAL '1 year'
      RETURNING id
    `

    return result.length
  } catch (error) {
    console.error("[v0] Error cleaning up old audit logs:", error)
    throw new Error("Erreur lors du nettoyage des anciens logs")
  }
}
