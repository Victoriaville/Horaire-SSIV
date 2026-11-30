export interface EmailTemplate {
  id: number
  type: string
  name: string
  subject: string
  body: string
  variables: string[]
  description: string | null
  created_at: Date | string
  updated_at: Date | string
}
