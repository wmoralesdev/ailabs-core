import { clerkMiddleware } from "@clerk/tanstack-react-start/server"
import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from "@tanstack/react-start"

import { aliasRedirectHref } from "@/lib/search-aliases"

const csrfMiddleware = createCsrfMiddleware({
  filter: (context) => context.handlerType === "serverFn",
})

/** Same 301 for every client. Aliases are not a second document. */
const searchAliasMiddleware = createMiddleware().server(
  ({ pathname, request, next, handlerType }) => {
    if (handlerType === "serverFn") {
      return next()
    }
    const href = aliasRedirectHref(pathname, new URL(request.url).search)
    if (!href) {
      return next()
    }
    return new Response(null, {
      status: 301,
      headers: { location: href },
    })
  }
)

// Clerk only backs /recap. Without keys the middleware stays off so the
// public site keeps working with no environment at all.
const env = typeof process !== "undefined" ? process.env : {}
const hasClerkKeys = Boolean(
  env.CLERK_SECRET_KEY &&
  (env.CLERK_PUBLISHABLE_KEY || env.VITE_CLERK_PUBLISHABLE_KEY)
)

export const startInstance = createStart(() => {
  return {
    // Browser server functions require same-origin requests.
    requestMiddleware: [
      ...(hasClerkKeys ? [clerkMiddleware()] : []),
      searchAliasMiddleware,
      csrfMiddleware,
    ],
  }
})
