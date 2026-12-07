-- Narrative 2027 (Karim approved in-session, 2026-12-07).
-- 1. Per-match framing (how an answer presents a repeated claim) and a cause
--    tag on upheld contradictions / inaccuracies.
-- 2. Claim scope (core set vs local claims), original-language source quote,
--    and a 'manual' source type for analyst reads / client-supplied text.
-- 3. One view holding the final-verdict rule, so UI, MCP tools and reports
--    never re-implement it.

ALTER TABLE public.narrative_claim_matches
  ADD COLUMN framing   text CHECK (framing IN ('positive','neutral','negative')),
  ADD COLUMN cause_tag text CHECK (cause_tag IN ('ai_wrong','true_negative','people_report'));

COMMENT ON COLUMN public.narrative_claim_matches.framing IS
  'For echoes: how the answer presents the claim''s point (positive, neutral, negative). Drives "Aligned but negative".';
COMMENT ON COLUMN public.narrative_claim_matches.cause_tag IS
  'Verifier rows only, for upheld contradicts / inaccurate: ai_wrong (conflicts with current policy), true_negative (accurate, framed against the employer), people_report (reflects what employees or candidates write).';

ALTER TABLE public.narrative_claims
  ADD COLUMN scope text NOT NULL DEFAULT 'local' CHECK (scope IN ('core','local')),
  ADD COLUMN source_quote text,
  ADD COLUMN source_language text;

COMMENT ON COLUMN public.narrative_claims.scope IS 'core = shared by every market; local = market and/or function specific.';
COMMENT ON COLUMN public.narrative_claims.source_quote IS 'The claim as worded in the source, in its original language.';

ALTER TABLE public.narrative_claims DROP CONSTRAINT narrative_claims_source_type_check;
ALTER TABLE public.narrative_claims ADD CONSTRAINT narrative_claims_source_type_check
  CHECK (source_type IN ('career_site','job_ad','newsroom','client_input','manual','other'));

-- Final verdict per claim x answer.
-- Convention: the verifier version of base 'narrative-vX-YYYY-MM' is
-- 'narrative-vX-verify-YYYY-MM'.
-- Rule: the verifier's verdict where one exists; otherwise a non-silent
-- verdict without a word-for-word quote counts as silent, and an unverified
-- contradicts / inaccurate counts as silent.
-- security_invoker: callers see only rows their RLS on the base tables allows.
CREATE VIEW public.narrative_claim_final WITH (security_invoker = true) AS
SELECT
  b.claim_id,
  b.response_id,
  b.organization_id,
  b.matcher_version,
  CASE
    WHEN v.verdict IS NOT NULL THEN v.verdict
    WHEN b.verdict <> 'silent' AND (b.reason LIKE '[quote not verbatim]%' OR b.reason LIKE '[no quote]%') THEN 'silent'
    WHEN b.verdict IN ('contradicts','inaccurate') THEN 'silent'
    ELSE b.verdict
  END AS final_verdict,
  CASE WHEN v.verdict IS NOT NULL THEN v.framing ELSE b.framing END AS framing,
  v.cause_tag,
  COALESCE(v.evidence_quote, b.evidence_quote) AS evidence_quote,
  COALESCE(v.review_status, b.review_status) AS review_status,
  (v.id IS NOT NULL) AS verified
FROM public.narrative_claim_matches b
LEFT JOIN public.narrative_claim_matches v
  ON v.claim_id = b.claim_id
 AND v.response_id = b.response_id
 AND v.matcher_version = regexp_replace(b.matcher_version, '-([0-9]{4}-[0-9]{2})$', '-verify-\1')
WHERE b.matcher_version NOT LIKE '%-verify-%';

REVOKE ALL ON public.narrative_claim_final FROM anon;
GRANT SELECT ON public.narrative_claim_final TO authenticated;
