export type PublicShowroomSection = {
  heading?: string
  body?: string
  photoUrl?: string | null
}

const EDITOR_PROMPT_COPY = new Set([
  'add here a welcome message',
  'a simple subsection',
  'more about the product you are selling',
  'share what makes your shop different',
])

/**
 * Template-editor prompts help a merchant while building a page, but they
 * are not finished shop content. Suppress only known built-in prompts.
 */
export function publicShowroomCopy(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  if (!trimmed) return null

  const normalized = trimmed.replace(/\s+/g, ' ').toLocaleLowerCase('en-US')
  return EDITOR_PROMPT_COPY.has(normalized) ? null : trimmed
}

export function cleanPublicShowroomSections(
  sections: readonly PublicShowroomSection[],
): PublicShowroomSection[] {
  return sections.flatMap((section) => {
    const heading = publicShowroomCopy(section.heading)
    const body = publicShowroomCopy(section.body)
    const photoUrl = section.photoUrl?.trim() ? section.photoUrl : null

    if (!heading && !body && !photoUrl) return []
    return [{ heading: heading ?? undefined, body: body ?? undefined, photoUrl }]
  })
}