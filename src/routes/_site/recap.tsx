import { ClerkProvider } from "@clerk/tanstack-react-start"
import { shadcn } from "@clerk/ui/themes"
import { createFileRoute, notFound } from "@tanstack/react-router"

import {
  RecapExperience,
  RecapPreview,
} from "@/components/recap/recap-experience"
import { isRecapEnabled } from "@/lib/recap-flag"
import { brandedTitle, buildPageMeta } from "@/lib/seo"

export const Route = createFileRoute("/_site/recap")({
  beforeLoad: () => {
    // Hidden until the owner turns on VITE_RECAP_ENABLED.
    if (!isRecapEnabled()) throw notFound()
  },
  loader: ({ context }) => context,
  head: ({ loaderData }) => {
    if (!loaderData) {
      return { meta: [{ name: "robots", content: "noindex, nofollow" }] }
    }
    const { locale, content } = loaderData
    return buildPageMeta({
      locale,
      path: "/recap",
      title: brandedTitle(content.recap.metaTitle),
      description: content.recap.metaDescription,
      noindex: true,
    })
  },
  component: RecapPage,
})

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as
  string | undefined

function RecapPage() {
  const { locale, content } = Route.useRouteContext()
  if (!publishableKey) {
    if (import.meta.env.DEV) {
      return <RecapPreview locale={locale} copy={content.recap} />
    }
    return (
      <div className="flex min-h-dvh items-center justify-center bg-night px-6 text-snow">
        <p className="max-w-prose text-center text-lg text-snow/70">
          {content.recap.signedOutHint}
        </p>
      </div>
    )
  }
  return (
    <ClerkProvider
      publishableKey={publishableKey}
      appearance={{ theme: shadcn }}
    >
      <RecapExperience locale={locale} copy={content.recap} />
    </ClerkProvider>
  )
}
