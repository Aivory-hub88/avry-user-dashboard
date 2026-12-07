import { redirect } from "next/navigation"
import { SERVICES } from "@/config/services"

/** Aivory Mail is its own product, bought and managed on its own site. */
export default function MailPage() {
  redirect(`${SERVICES.MAIL_APP}/checkout`)
}
