"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Badge } from "@/components/ui/badge"

interface MobileNavProps {
  userName: string
  isAdmin?: boolean
  replacementsBadgeCount?: number
  exchangesBadgeCount?: number
  absencesBadgeCount?: number
  notificationErrorsCount?: number
}

export function MobileNav({
  userName,
  isAdmin,
  replacementsBadgeCount = 0,
  exchangesBadgeCount = 0,
  absencesBadgeCount = 0,
  notificationErrorsCount = 0,
}: MobileNavProps) {
  const [open, setOpen] = React.useState(false)
  const pathname = usePathname()

  const navItems = [
    { href: "/dashboard", label: "Tableau de bord" },
    { href: "/dashboard/calendar?scrollToToday=true", label: "Calendrier" },
    { href: "/dashboard/replacements", label: "Remplacements" },
    { href: "/dashboard/exchanges", label: "Échanges" },
    { href: "/dashboard/absences", label: "Absences" },
    { href: "/dashboard/settings", label: "Paramètres" },
    ...(isAdmin
      ? [
          { href: "/dashboard/admin/audit-logs", label: "Journal d'activités" },
        ]
      : []),
  ]

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="sm" className="md:hidden">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-[280px]">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <div className="w-8 h-8 bg-red-600 rounded-full flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M17.657 18.657A8 8 0 016.343 7.343S7 9 9 10c0-2 .5-5 2.986-7C14 5 16.09 5.777 17.656 7.343A7.975 7.975 0 0120 13a7.975 7.975 0 01-2.343 5.657z"
                />
              </svg>
            </div>
            Horaire SSIV
          </SheetTitle>
        </SheetHeader>

        <div className="mt-6 flex flex-col gap-2">
          <div className="px-3 py-2 text-sm text-muted-foreground border-b border-border mb-2">{userName}</div>

          {navItems.map((item) => (
            <Link key={item.href} href={item.href} scroll={false} onClick={() => setOpen(false)}>
              <Button
                variant={pathname === item.href ? "secondary" : "ghost"}
                className="w-full justify-start"
                size="sm"
              >
                <span className="flex items-center justify-between w-full">
                  <span>{item.label}</span>
                  {item.label === "Remplacements" && replacementsBadgeCount > 0 && (
                    <Badge className="ml-2 bg-red-600 text-white">
                      {replacementsBadgeCount > 99 ? "99+" : replacementsBadgeCount}
                    </Badge>
                  )}
                  {item.label === "Échanges" && exchangesBadgeCount > 0 && (
                    <Badge className="ml-2 bg-red-600 text-white">
                      {exchangesBadgeCount > 99 ? "99+" : exchangesBadgeCount}
                    </Badge>
                  )}
                  {item.label === "Absences" && absencesBadgeCount > 0 && (
                    <Badge className="ml-2 bg-red-600 text-white">
                      {absencesBadgeCount > 99 ? "99+" : absencesBadgeCount}
                    </Badge>
                  )}
                  {item.label === "Paramètres" && notificationErrorsCount > 0 && (
                    <span className="ml-2 text-amber-600 text-lg">⚠️</span>
                  )}
                </span>
              </Button>
            </Link>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}
