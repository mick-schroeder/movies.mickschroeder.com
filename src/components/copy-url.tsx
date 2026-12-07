import { Braces, Check, Copy } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { cn } from "@/lib/utils"

interface Props {
  label: string
  url: string
  /** Where the label links, to sit in a row of buttons: outlined like them, and
   * only as wide as its URL. */
  href?: string
}

/** A read-only URL, its label inline before it and a Copy button after. */
export function CopyUrl({ label, url, href }: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      // Clipboard blocked: select the URL so it can be copied by hand
      input.current?.select()
    }
  }

  return (
    <InputGroup
      className={cn(
        href
          ? "w-auto max-w-full border-border bg-transparent"
          : "max-w-2xl flex-1"
      )}
    >
      <InputGroupAddon>
        {href ? (
          <a
            href={href}
            className="flex items-center gap-1.5 whitespace-nowrap text-foreground hover:underline"
          >
            <Braces aria-hidden="true" className="size-4" />
            {label}
          </a>
        ) : (
          <label htmlFor={id} className="font-semibold text-foreground">
            {label}
          </label>
        )}
      </InputGroupAddon>
      <InputGroupInput
        id={id}
        ref={input}
        readOnly
        aria-label={href && `${label} URL`}
        value={url}
        onFocus={(event) => event.target.select()}
        className={cn(
          "font-mono",
          href && "field-sizing-content text-ellipsis text-muted-foreground"
        )}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton onClick={copy}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
