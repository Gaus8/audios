import { type ComponentPropsWithoutRef } from 'react'

export function navigate(href: string, replace = false) {
  if (window.location.pathname + window.location.search === href) return
  if (replace) window.history.replaceState(null, '', href)
  else window.history.pushState(null, '', href)
  window.dispatchEvent(new PopStateEvent('popstate'))
  window.scrollTo(0, 0)
}

export function AppLink({ href, ...props }: ComponentPropsWithoutRef<'a'> & { href: string }) {
  return <a {...props} href={href} onClick={(event) => {
    props.onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey ||
      event.altKey || (props.target && props.target !== '_self') || props.download !== undefined) return
    event.preventDefault()
    navigate(href)
  }} />
}
