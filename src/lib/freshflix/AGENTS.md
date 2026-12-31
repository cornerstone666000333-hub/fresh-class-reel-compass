# Reelplexi
- Keep new Reelplexi metadata and import progress in Lovable Cloud, separate from the legacy D1 Studio; bounded RLS reads and server-only signing protect the existing archive during provider failures.
- Apply Reelplexi website signatures at the shared outbound request boundary with Web Crypto; a configured invalid signing key must fail closed, never fall back to unsigned requests.
