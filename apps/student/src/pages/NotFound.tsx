import { Link } from "react-router"

import { Message, primaryButton } from "../components/ui"

export function NotFound({ what = "page" }: { what?: "page" | "course" | "lesson" | "certificate" }) {
  return (
    <div className="page">
      <title>Not found | Learning Engine</title>
      <Message title={`This ${what} isn't here`} action={<Link to="/" className={primaryButton}>See all courses</Link>}>
        {what === "page" ? "The address may be mistyped." : "It may have been moved or taken down, or the address may be mistyped."}
      </Message>
    </div>
  )
}
