"use server"

import { sql } from "@/lib/db"
import { getSession } from "@/app/actions/auth"
import { revalidatePath } from "next/cache"

export async function getUserNotifications(userId: number) {
  const notifications = await sql`
    SELECT * FROM notifications
    WHERE user_id = ${userId}
    ORDER BY created_at DESC
    LIMIT 50
  `
  return notifications
}

export async function getUnreadCount(userId: number) {
  const result = await sql`
    SELECT COUNT(*) as count FROM notifications
    WHERE user_id = ${userId} AND is_read = false
  `
  return result[0]?.count || 0
}

export async function markAsRead(notificationId: number) {
  const user = await getSession()
  if (!user) {
    return { error: "Non authentifié" }
  }

  try {
    await sql`
      UPDATE notifications
      SET is_read = true
      WHERE id = ${notificationId} AND user_id = ${user.id}
    `
    revalidatePath("/dashboard/notifications")
    return { success: true }
  } catch (error) {
    return { error: "Erreur lors de la mise à jour" }
  }
}

export async function markAllAsRead() {
  const user = await getSession()
  if (!user) {
    return { error: "Non authentifié" }
  }

  try {
    await sql`
      UPDATE notifications
      SET is_read = true
      WHERE user_id = ${user.id} AND is_read = false
    `
    revalidatePath("/dashboard/notifications")
    return { success: true }
  } catch (error) {
    return { error: "Erreur lors de la mise à jour" }
  }
}

export async function deleteNotification(notificationId: number) {
  const user = await getSession()
  if (!user) {
    return { error: "Non authentifié" }
  }

  try {
    await sql`
      DELETE FROM notifications
      WHERE id = ${notificationId} AND user_id = ${user.id}
    `
    revalidatePath("/dashboard/notifications")
    return { success: true }
  } catch (error) {
    console.error("[v0] Delete all notifications error:", error)
    return { error: "Erreur lors de la suppression" }
  }
}

export async function deleteAllNotifications() {
  const user = await getSession()
  if (!user) {
    return { error: "Non authentifié" }
  }

  try {
    await sql`
      DELETE FROM notifications
      WHERE user_id = ${user.id}
    `
    revalidatePath("/dashboard/notifications")
    return { success: true }
  } catch (error) {
    console.error("[v0] Delete all notifications error:", error)
    return { error: "Erreur lors de la suppression" }
  }
}

export async function createNotification(
  userId: number,
  title: string,
  message: string,
  type: string,
  relatedId?: number,
  relatedType?: string,
  sentBy?: number,
) {
  try {
    console.log("[v0] createNotification called:", { userId, title, type, relatedId, relatedType })

    const channelsSent: string[] = ["in_app"]
    const channelsFailed: string[] = []
    let deliveryStatus = "success"
    let errorMessage: string | null = null

    // Create in-app notification
    await sql`
      INSERT INTO notifications (user_id, title, message, type, related_id, related_type, sent_by)
      VALUES (${userId}, ${title}, ${message}, ${type}, ${relatedId || null}, ${relatedType || null}, ${sentBy || null})
    `

    const notificationResult = await sql`
      SELECT id FROM notifications 
      WHERE user_id = ${userId} 
      AND type = ${type}
      AND created_at >= NOW() - INTERVAL '5 seconds'
      ORDER BY created_at DESC 
      LIMIT 1
    `
    const notificationId = notificationResult[0]?.id

    // Get user preferences and contact info
    const userPrefs = await sql`
      SELECT 
        u.first_name,
        u.last_name
      FROM users u
      LEFT JOIN notification_preferences np ON u.id = np.user_id
      WHERE u.id = ${userId}
    `

    if (userPrefs.length === 0) {
      deliveryStatus = "skipped"
      errorMessage = "User not found"
      if (notificationId) {
        await sql`
          UPDATE notifications 
          SET delivery_status = ${deliveryStatus},
              channels_sent = ${channelsSent},
              channels_failed = ${channelsFailed},
              error_message = ${errorMessage}
          WHERE id = ${notificationId}
        `
      }
      return { success: true }
    }

    console.log("[v0] Final notification status:", {
      channelsSent,
      channelsFailed,
      deliveryStatus,
      errorMessage,
    })

    if (channelsFailed.length > 0 && channelsSent.length === 1) {
      deliveryStatus = "partial"
    } else if (channelsFailed.length > 0) {
      deliveryStatus = "partial"
    } else if (channelsSent.length === 1) {
      deliveryStatus = "success"
    }

    if (notificationId) {
      await sql`
        UPDATE notifications 
        SET delivery_status = ${deliveryStatus},
            channels_sent = ${channelsSent},
            channels_failed = ${channelsFailed},
            error_message = ${errorMessage}
        WHERE id = ${notificationId}
      `
    }

    return {
      success: true,
      channelsSent,
      channelsFailed,
      deliveryStatus,
    }
  } catch (error) {
    console.error("[v0] Notification error:", error)
    return { error: "Erreur lors de la création de la notification" }
  }
}

export async function getUserPreferences(userId: number) {
  const prefs = await sql`
    SELECT 
      np.*
    FROM notification_preferences np
    WHERE np.user_id = ${userId}
  `
  return prefs[0] || null
}

export async function updateUserPreferences(
  userId: number,
  preferences: {
    enable_app?: boolean
    notify_replacement_available?: boolean
    notify_replacement_accepted?: boolean
    notify_replacement_rejected?: boolean
  },
) {
  const user = await getSession()
  if (!user || user.id !== userId) {
    return { error: "Non autorisé" }
  }

  try {
    // Check if preferences already exist
    const existing = await sql`
      SELECT * FROM notification_preferences
      WHERE user_id = ${userId}
    `

    if (existing.length === 0) {
      await sql`
        INSERT INTO notification_preferences (
          user_id,
          enable_app,
          notify_replacement_available,
          notify_replacement_accepted,
          notify_replacement_rejected
        ) VALUES (
          ${userId},
          ${preferences.enable_app ?? true},
          ${preferences.notify_replacement_available ?? false},
          ${preferences.notify_replacement_accepted ?? false},
          ${preferences.notify_replacement_rejected ?? false}
        )
      `
    } else {
      await sql`
        UPDATE notification_preferences
        SET
          enable_app = ${preferences.enable_app ?? existing[0].enable_app},
          notify_replacement_available = ${preferences.notify_replacement_available ?? existing[0].notify_replacement_available},
          notify_replacement_accepted = ${preferences.notify_replacement_accepted ?? existing[0].notify_replacement_accepted},
          notify_replacement_rejected = ${preferences.notify_replacement_rejected ?? existing[0].notify_replacement_rejected},
          updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ${userId}
      `
    }

    revalidatePath("/dashboard/settings")
    return { success: true }
  } catch (error) {
    console.error("[v0] Update preferences error:", error)
    return { error: "Erreur lors de la mise à jour des préférences" }
  }
}

export async function createBatchNotificationsInApp(
  userIds: number[],
  title: string,
  message: string,
  type: string,
  relatedId?: number,
  relatedType?: string,
  sentBy?: number,
) {
  if (userIds.length === 0) return

  console.log(`[v0] Starting parallel notification creation for ${userIds.length} users`)
  const startTime = Date.now()

  try {
    // Create all notifications in parallel with Promise.allSettled
    // This ensures ALL notifications are attempted, even if some fail
    const results = await Promise.allSettled(
      userIds.map(async (userId) => {
        let deliveryStatus: "pending" | "success" | "failed" | "partial" | "skipped" = "pending"
        const channelsSent: string[] = ["in_app"]
        const channelsFailed: string[] = []
        let errorMessage: string | null = null
        let notificationId: number | null = null

        try {
          // Insert notification in database
          await sql`
            INSERT INTO notifications (user_id, title, message, type, related_id, related_type, sent_by)
            VALUES (${userId}, ${title}, ${message}, ${type}, ${relatedId || null}, ${relatedType || null}, ${sentBy || null})
          `

          // Get the notification ID
          const notificationResult = await sql`
            SELECT id FROM notifications 
            WHERE user_id = ${userId} 
            AND type = ${type}
            AND created_at >= NOW() - INTERVAL '5 seconds'
            ORDER BY created_at DESC 
            LIMIT 1
          `
          notificationId = notificationResult[0]?.id || null

          // Get user preferences
          const userPrefs = await sql`
            SELECT 
              u.email,
              u.first_name,
              u.last_name,
              np.notify_replacement_available,
              np.notify_replacement_accepted,
              np.notify_replacement_rejected
            FROM users u
            LEFT JOIN notification_preferences np ON u.id = np.user_id
            WHERE u.id = ${userId}
          `

          if (userPrefs.length === 0) {
            deliveryStatus = "skipped"
            errorMessage = "User not found"
          } else {
            const user = userPrefs[0]

            // Check if user should receive this notification type
            let shouldReceive = true
            if (type === "replacement_available") {
              shouldReceive = user.notify_replacement_available !== false
            } else if (type === "replacement_accepted") {
              shouldReceive = user.notify_replacement_accepted !== false
            } else if (type === "replacement_rejected") {
              shouldReceive = user.notify_replacement_rejected !== false
            }

            if (!shouldReceive) {
              deliveryStatus = "skipped"
              errorMessage = "User opted out of this notification type"
            } else {
              deliveryStatus = "success"
              channelsSent.push("in_app")
            }
          }

          // Update notification with delivery status
          if (notificationId) {
            await sql`
              UPDATE notifications 
              SET delivery_status = ${deliveryStatus},
                  channels_sent = ${channelsSent},
                  channels_failed = ${channelsFailed},
                  error_message = ${errorMessage}
              WHERE id = ${notificationId}
            `
          }

          return { userId, success: true, deliveryStatus, channelsSent, channelsFailed }
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error)
          console.error(`[v0] Critical error for user ${userId}:`, errorMsg)

          // Try to update notification status even on critical error
          if (notificationId) {
            try {
              await sql`
                UPDATE notifications 
                SET delivery_status = 'failed',
                    channels_failed = ${["in_app"]},
                    error_message = ${errorMsg}
                WHERE id = ${notificationId}
              `
            } catch (updateError) {
              console.error(`[v0] Failed to update notification ${notificationId}:`, updateError)
            }
          }

          return { userId, success: false, error: errorMsg }
        }
      }),
    )

    // Analyze results
    const successful = results.filter((r) => r.status === "fulfilled" && r.value.success).length
    const failed = results.filter(
      (r) => r.status === "rejected" || (r.status === "fulfilled" && !r.value.success),
    ).length

    const duration = Date.now() - startTime
    console.log(`[v0] ═══════════════════════════════════════════════`)
    console.log(`[v0] Batch notification summary:`)
    console.log(`[v0] Total users: ${userIds.length}`)
    console.log(`[v0] Successful: ${successful}`)
    console.log(`[v0] Failed: ${failed}`)
    console.log(`[v0] Duration: ${duration}ms (avg ${Math.round(duration / userIds.length)}ms/user)`)
    console.log(`[v0] ═══════════════════════════════════════════════`)

    // Log any failures with details
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        console.error(`[v0] User ${userIds[index]} rejected:`, result.reason)
      } else if (result.status === "fulfilled" && !result.value.success) {
        console.error(`[v0] User ${userIds[index]} failed:`, result.value.error)
      }
    })
  } catch (error) {
    console.error("[v0] Fatal error in batch notification creation:", error)
    throw error
  }
}

export async function createBatchNotifications(
  notifications: Array<{
    userId: number
    title: string
    message: string
    type: string
    relatedId?: number
    relatedType?: string
  }>,
) {
  if (notifications.length === 0) {
    return { success: true }
  }

  try {
    console.log("[v0] Creating batch notifications for", notifications.length, "users")

    // Insert all notifications in a single query
    await createBatchNotificationsInApp(
      notifications.map((n) => n.userId),
      notifications[0].title,
      notifications[0].message,
      notifications[0].type,
      notifications[0].relatedId || null,
      notifications[0].relatedType || null,
    )

    console.log("[v0] Batch notifications created successfully")

    return { success: true }
  } catch (error) {
    console.error("[v0] Batch notification error:", error)
    return { error: "Erreur lors de la création des notifications" }
  }
}
