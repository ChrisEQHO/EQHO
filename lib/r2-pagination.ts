import type { ListObjectsV2CommandOutput } from '@aws-sdk/client-s3'

// AWS/R2 list requests return at most one page. Fail instead of silently
// treating a truncated page as the full cloud library.
export async function listAllR2Pages(
  load: (token?: string) => Promise<ListObjectsV2CommandOutput>,
): Promise<ListObjectsV2CommandOutput[]> {
  const pages: ListObjectsV2CommandOutput[] = []
  const seen = new Set<string>()
  let token: string | undefined
  do {
    const page = await load(token)
    pages.push(page)
    if (!page.IsTruncated) break
    token = page.NextContinuationToken
    if (!token || seen.has(token)) throw new Error('Incomplete R2 listing')
    seen.add(token)
  } while (token)
  return pages
}
